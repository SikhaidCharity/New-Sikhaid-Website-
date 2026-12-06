'use client';

import { Suspense, useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { PaymentCancelled, payDonation, payMonthly } from '@/lib/pay';
import { LIVE_SLUG, bySlug, fmt } from '@/lib/data';
import './DonationCard.css';
import { donateCardStyle } from '@/lib/donate-color';
import { CURRENCIES, CURRENCY_CODES, currencyOf, formatMoney, isCurrency, toInr } from '@/lib/currency';
import { useRates } from '@/lib/fx-client';
import { giftTiersFor } from '@/lib/gift-tiers';
import trust80g from '@/lib/content/trust-80g.json';
import { EXTRA_MAX_QTY, EXTRA_UNIT_PRICE, extraOfferFor } from '@/lib/extra-offers';
import { setPassword as setDonorPassword, signInAfterDonation } from '@/lib/donor-api';

const AMOUNTS = [500, 1500, 2500, 5000];
const SUGGESTED_AMOUNT = 2500;
const OLD_AMOUNTS = '701,1701,2701,5701';
const MIN_AMOUNT = 300;
// Campaigns saved with the old standard minimum (₹100) use the current one.
const OLD_MIN_AMOUNT = 100;
const TIP_SLABS = [
  { value: 0, label: 'No thanks' },
  { value: 5, label: '5%' },
  { value: 12, label: '12%' },
  { value: 18, label: '18%' },
];
const DEFAULT_TIP = 12;
const PAN_REQUIRED_FROM = 2000;
const PAN_PATTERN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
const UTM_STORAGE_KEY = 'sa-utm';
// Params that describe the open card, removed from the URL when it closes.
const CARD_PARAMS = ['donate', 'amount', 'amt', 'monthly', 'student'];

const GENERAL_FUND = { slug: 'general', title: 'Where it’s needed most' };

const PAYMENT_METHODS = [
  ['upi', 'UPI', 'Google Pay, PhonePe, Paytm, BHIM, or scan a QR'],
  ['card', 'Debit or credit card', 'Visa, Mastercard, RuPay'],
  ['nb', 'Net banking', 'All major Indian banks'],
  ['wallet', 'Wallets', 'Paytm, Mobikwik and more'],
];

// Donors abroad pay by card or PayPal in their own currency.
const INTERNATIONAL_METHODS = [
  ['card', 'Credit or debit card', 'Visa, Mastercard, American Express'],
  ['paypal', 'PayPal', 'Pay with your PayPal account'],
];
// Phone country code shown first for each currency; donors can change it.
const DIAL_CODES = { USD: '+1', CAD: '+1', GBP: '+44', EUR: '+49', AUD: '+61', AED: '+971' };

const DONATE_LINK = /^\/donate(?:\/([^/]+))?(?:\/checkout)?\/?$/i;
const CAMPAIGN_PATH = /^(?:\/test)?\/campaigns?\/([^/]+)/;
// The team's test site (sikhaid.ngo/test and /test/campaigns/<slug>): the only place a donation can be ₹1.
const TEST_SITE = /^\/test(?:\/|$)/;

// The international donation page: one campaign, shown in the donor's own currency.
export const INTERNATIONAL_PATH = '/international-donation';
export const INTERNATIONAL_SLUG = 'mission-garmahat'; // Mission Garmahat (winter blankets)
// Campaign landing pages reached only by link: the card opens on the page for that campaign.
const LANDING_PAGES = { [INTERNATIONAL_PATH]: INTERNATIONAL_SLUG, '/nospotindia': 'no-spot' };
const slugForPath = (pathname) => LANDING_PAGES[pathname?.replace(/\/$/, '')] || pathname?.match(CAMPAIGN_PATH)?.[1];
// A landing page can dress the card in its own colours (only there; the campaign's own pages keep theirs).
const LANDING_THEMES = { '/nospotindia': { donateColor: '#A3375F', donateStyle: 'solid' } };

// Meta's browser id (_fbp) and ad click id (_fbc) for the server-side "Purchase" (admin lib/meta-capi.js),
// so Meta can match a donation to the ad even when its Pixel is blocked. The click id comes from the
// _fbc cookie, or from the fbclid the ad brought (kept for this visit).
const FBCLID_KEY = 'sa_fbclid';
function readCookie(name) {
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : '';
}
function metaTracking() {
  try {
    let fbc = readCookie('_fbc');
    if (!fbc) {
      const saved = JSON.parse(sessionStorage.getItem(FBCLID_KEY) || 'null');
      if (saved?.id) fbc = `fb.1.${saved.at}.${saved.id}`;
    }
    return { fbp: readCookie('_fbp'), fbc, url: window.location.href.split('#')[0] };
  } catch (e) {
    return {};
  }
}

// GTM's Meta "Purchase" tag calls fbq('track', 'Purchase', {...}) without an event id. This passes the
// Razorpay payment id along as eventID, the same id the admin sends to Meta's Conversions API, so Meta
// counts a donation once when it hears from both. Works without editing the GTM tag.
function withPurchaseEventId(eventId) {
  try {
    window.__saPurchaseEventId = eventId;
    const fbq = window.fbq;
    if (typeof fbq !== 'function' || fbq.__saWrapped) return;
    const wrapped = function (...args) {
      if (args[0] === 'track' && args[1] === 'Purchase' && !args[3] && window.__saPurchaseEventId) {
        args[2] = args[2] || {};
        args[3] = { eventID: window.__saPurchaseEventId };
      }
      return fbq.apply(this, args);
    };
    Object.keys(fbq).forEach((key) => { wrapped[key] = fbq[key]; });
    wrapped.__saWrapped = true;
    window.fbq = wrapped;
  } catch (e) {}
}

function readStoredUtm() {
  try {
    return JSON.parse(sessionStorage.getItem(UTM_STORAGE_KEY) || '{}');
  } catch (e) {
    return {};
  }
}


// 32 random hex characters from the browser's secure random generator.
function newDownloadToken() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function DonationCard({ campaign, initialAmount, initialMonthly, initialPlan, student, onClose, currency, onCurrency }) {
  const router = useRouter();
  // On the international page everything is in the donor's own currency (USD, EUR, GBP, CAD, AUD, AED).
  const intl = currency ? currencyOf(currency) : null;
  const rates = useRates();
  const money = (n) => (intl ? formatMoney(n, intl.code) : fmt(n));
  // Each campaign can set its own amounts in the admin panel.
  // A campaign still on the old standard amounts (₹701 / 1,701 / 2,701 / 5,701) gets the current ones.
  const custom = campaign.donationAmounts?.length && campaign.donationAmounts.join() !== OLD_AMOUNTS;
  // Mission Garmahat shows what each amount does (lib/gift-tiers.js) instead of plain amounts.
  const gifts = intl ? null : giftTiersFor(campaign);
  const amounts = intl ? intl.amounts : gifts ? gifts.tiers.map((t) => t.amount) : custom ? campaign.donationAmounts : AMOUNTS;
  const suggestedAmount = intl ? intl.suggested : gifts ? gifts.suggested : (custom && campaign.suggestedAmount) || SUGGESTED_AMOUNT;
  const savedMin = Number(campaign.minAmount) || 0;
  const minAmount = intl ? intl.min : savedMin && savedMin !== OLD_MIN_AMOUNT ? savedMin : MIN_AMOUNT;
  // SikhAid Siksha: fixed choices only, picked by key (two of them are the same amount).
  const fixed = Boolean(gifts?.fixed);
  const tierKey = (t) => t.key || String(t.amount);
  // A typed amount (plan "custom", or just ?amount=) starts with no tab chosen.
  const customStart = fixed && (initialPlan === 'custom' || (!initialPlan && initialAmount > 0)) && initialAmount >= minAmount;
  const startTier = fixed && !customStart
    ? gifts.tiers.find((t) => tierKey(t) === initialPlan) || gifts.tiers.find((t) => tierKey(t) === gifts.suggested) || gifts.tiers[0]
    : null;
  // Adopt a Child (SikhAid Siksha): until a student is picked, step 1 is the amount only and its button
  // opens the campaign's list of students. With no students listed, the card works as usual.
  const adoptFirst = Boolean(gifts?.adopt && !student && (campaign.students || []).some((s) => s.name && !s.adopted));
  const startAmount = startTier ? startTier.amount : initialAmount >= minAmount ? initialAmount : suggestedAmount;

  const [step, setStep] = useState('details');
  const [amountText, setAmountText] = useState(String(startAmount));
  const [isMonthly, setIsMonthly] = useState(fixed ? false : initialMonthly);
  const [pickedTier, setPickedTier] = useState(startTier ? tierKey(startTier) : '');
  const [tipPercent, setTipPercent] = useState(DEFAULT_TIP);
  const [donor, setDonor] = useState({ name: '', email: '', phone: '', pan: '', dial: intl ? DIAL_CODES[intl.code] : '+91' });
  const [createAccount, setCreateAccount] = useState(true);
  // Adopt a Child: the donor sets their account password here, so they can sign in later
  // (email + password, or phone + WhatsApp code) and follow their child's updates.
  const askPassword = Boolean(gifts?.adopt && student);
  const [accountPassword, setAccountPassword] = useState('');
  const [whatsappUpdates, setWhatsappUpdates] = useState(true);
  const [method, setMethod] = useState(intl ? 'card' : 'upi');
  const [errors, setErrors] = useState({});
  const [paying, setPaying] = useState(false);
  // The "add one more" offer (blanket on Langar Sewa, langar on Mission Garmahat): asked once, on Pay.
  const offer = !intl ? extraOfferFor(campaign.slug) : null;
  const [offerOpen, setOfferOpen] = useState(false);
  const [offerQty, setOfferQty] = useState(1);
  // The donor's answer ({ offer, accepted, qty }), asked on Continue to Payment and used when paying.
  const [extraChoice, setExtraChoice] = useState(null);
  const [payError, setPayError] = useState('');

  const amount = parseInt(amountText, 10) || 0;
  const chosenTier = fixed ? gifts.tiers.find((t) => tierKey(t) === pickedTier) : gifts?.tiers.find((t) => t.amount === amount);
  // What SikhAid adds on its side (Siksha), not charged to the donor.
  const matchAmount = gifts?.match ? amount : 0;
  // SikhAid Siksha's "Every month": a real monthly subscription (UPI AutoPay or card), charged today and then monthly.
  const recurring = Boolean(chosenTier?.monthly);
  const tipFor = (percent) => Math.round((amount * percent) / 100);
  const tipAmount = tipFor(tipPercent);
  const total = amount + tipAmount;
  // The blanket / langar the donor added at the offer (0 if they said no thanks).
  const extraAmount = extraChoice?.accepted ? extraChoice.qty * EXTRA_UNIT_PRICE : 0;
  const payTotal = total + extraAmount;
  // PAN is for Indian income tax only, so it isn't asked on the international page.
  const panRequired = !intl && total >= PAN_REQUIRED_FROM;
  const suffix = isMonthly || chosenTier?.monthly ? '/month' : '';

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const updateDonor = (field, value) => {
    setDonor((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  };

  const validate = () => {
    const found = {};
    const pan = donor.pan.trim();
    if (amount < minAmount) found.amount = `Minimum amount ${money(minAmount)}`;
    if (!donor.name.trim()) found.name = 'Please enter your full name.';
    if (!donor.email.trim()) {
      found.email = 'Please enter your email address.';
    } else if (!/\S+@\S+\.\S+/.test(donor.email)) {
      found.email = 'Please enter a valid email.';
    }
    if (!donor.phone.trim()) {
      found.phone = 'Please enter your mobile number.';
    } else if (intl ? !/^[0-9]{6,14}$/.test(donor.phone) : !/^[0-9]{10}$/.test(donor.phone)) {
      found.phone = intl ? 'Please enter your mobile number (digits only, without the country code).' : 'Please enter your 10-digit mobile number.';
    }
    if (intl && !/^\+[0-9]{1,4}$/.test(donor.dial)) found.phone = 'Please check the country code (e.g. +44).';
    if (askPassword && createAccount && accountPassword.length < 8) found.password = 'Please choose a password of at least 8 characters.';
    if (panRequired && !pan) {
      found.pan = `PAN is mandatory for donations of ${fmt(PAN_REQUIRED_FROM)} or more.`;
    } else if (pan && !PAN_PATTERN.test(pan)) {
      found.pan = 'Please enter a valid 10-character PAN (e.g. ABCDE1234F).';
    }
    return found;
  };

  // Adopt a Child, step 1 is the amount only. The donor then picks a student on the campaign's adopt page,
  // which opens this card again (with the student) for their details and payment.
  const handleAdopt = () => {
    if (amount < minAmount) {
      setErrors({ amount: `Minimum amount ${money(minAmount)}` });
      document.getElementById('dc-amount')?.focus();
      return;
    }
    const params = new URLSearchParams({
      plan: pickedTier || 'custom',
      ...(!pickedTier && { amount: String(amount) }),
      ...readStoredUtm(),
    });
    router.push(`/campaigns/${campaign.slug}/adopt?${params.toString()}`);
  };


  const handleContinue = () => {
    const found = validate();
    setErrors(found);
    const firstInvalid = ['amount', 'name', 'email', 'phone', 'pan', 'password'].find((field) => found[field]);
    if (firstInvalid) {
      document.getElementById(`dc-${firstInvalid}`)?.focus();
      return;
    }
    // On a campaign with an offer (one-time gifts), the offer shows first; its answer leads on to payment.
    if (offer && !isMonthly) {
      setExtraChoice(null);
      setOfferOpen(true);
      return;
    }
    setExtraChoice(null);
    setStep('payment');
  };

  // Monthly giving runs on the live site's page for now (UPI AutoPay / card mandates).
  const monthlyLink = () => {
    const own = campaign.slug && campaign.slug !== 'general' ? LIVE_SLUG[campaign.testOf || campaign.slug] || campaign.testOf || campaign.slug : '';
    const slug = own ? `/${own}` : '';
    const params = new URLSearchParams({ type: 'monthly', ...readStoredUtm() });
    return `https://www.sikhaid.ngo/donate${slug}?${params.toString()}`;
  };

  const handlePay = () => {
    if (paying) return;
    if (isMonthly) {
      window.location.assign(monthlyLink());
      return;
    }
    payNow();
  };

  const chooseOffer = (accepted) => {
    setExtraChoice({ offer: offer.offer, accepted, qty: accepted ? offerQty : 0 });
    setOfferOpen(false);
    setStep('payment');
  };

  const payNow = async () => {
    if (paying) return;
    // What the donor added on top (recorded either way, so the admin sees opt-ins and opt-outs).
    const extra = extraChoice && { ...extraChoice, unitPrice: EXTRA_UNIT_PRICE, amount: extraAmount };
    const utm = readStoredUtm();
    const donorRecord = {
      name: donor.name.trim(),
      email: donor.email.trim(),
      phone: intl ? `${donor.dial} ${donor.phone}` : donor.phone,
      pan: intl ? '' : donor.pan.trim(),
    };
    // International gifts are kept in rupees for the admin's totals, with the donor's own currency alongside.
    const rate = intl ? rates[intl.code] : 1;
    const inINR = (n) => (intl ? toInr(n, intl.code, rates) : n);
    // Private code that lets this donor download their receipt and 80G certificate later.
    const downloadToken = newDownloadToken();
    const donation = {
      // Replaced by the Razorpay payment id once paid; the admin requires one to be present.
      receiptNo: 'pending',
      downloadToken,
      amount: inINR(amount),
      tipAmt: inINR(tipAmount),
      grandTotal: inINR(payTotal),
      ...(extra && { extra }),
      // From sikhaid.ngo/test: saved as a test payment, left out of the public totals.
      ...(campaign.testMode && { test: true }),
      tracking: metaTracking(),
      ...(intl && {
        international: true,
        currency: intl.code,
        foreignAmount: amount,
        foreignTip: tipAmount,
        foreignTotal: total,
        fxRate: rate,
      }),
      cause: campaign.title,
      causeSlug: campaign.slug,
      isMonthly: recurring,
      // SikhAid Siksha: which choice (one-month / monthly / yearly) and what SikhAid adds.
      // SikhAid Siksha: which choice, the student being adopted, and what SikhAid adds (if shown).
      ...(fixed && chosenTier && { plan: chosenTier.plan }),
      ...(matchAmount > 0 && { sikhaidMatch: matchAmount }),
      ...(student && { student: { id: student.id, name: student.name } }),
      paymentMethod: method,
      donor: donorRecord,
      optAccount: createAccount,
      optWa: whatsappUpdates,
      utm,
    };

    setPaying(true);
    setPayError('');
    let paid;
    try {
      const pay = recurring ? payMonthly : payDonation;
      paid = await pay(donation, {
        method,
        description: campaign.title,
        color: campaign.donateColor || undefined,
      });
    } catch (e) {
      setPaying(false);
      setPayError(e instanceof PaymentCancelled ? e.message : e.message || 'Payment could not be completed. Please try again.');
      return;
    }

    const now = new Date();
    const receipt = {
      ...donation,
      receiptNo: paid.receiptNo,
      razorpayPaymentId: paid.paymentId,
      paidAt: now.toISOString(),
      date: now.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
      time: now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
      taxDeductible: intl ? 0 : Math.round(amount * 0.5),
    };
    try {
      sessionStorage.setItem('sa-latest-receipt', JSON.stringify(receipt));
      const history = JSON.parse(localStorage.getItem('sa_donations') || '[]');
      history.unshift(receipt);
      localStorage.setItem('sa_donations', JSON.stringify(history));
      localStorage.setItem('sa_donor_profile', JSON.stringify(donorRecord));
      localStorage.setItem('sa_donor_email', donorRecord.email);
    } catch (e) {}
    // Tells Google Tag Manager (where a page loads it) that a donation was paid: Meta "Purchase".
    try {
      // event_id = the Razorpay payment id, the same id the admin sends to Meta's Conversions API, so a
      // donation seen by both is counted once (withPurchaseEventId hands it to fbq as eventID).
      withPurchaseEventId(paid.paymentId);
      window.dataLayer?.push({ event: 'purchase', donation_value: inINR(payTotal), value: inINR(payTotal), currency: 'INR', transaction_id: paid.paymentId, event_id: paid.paymentId });
    } catch (e) {}

    // Adopt a Child: open the donor's account now with the password they chose (the thank-you page
    // then shows them signed in). If this fails, the thank-you page still offers to set a password.
    if (askPassword && createAccount && accountPassword.length >= 8) {
      try {
        const account = await signInAfterDonation(paid.receiptNo, downloadToken);
        // An account that already has a password keeps it (they sign in with the one they made before).
        if (!account?.hasPassword) await setDonorPassword(accountPassword);
      } catch (e) {}
    }

    const query = new URLSearchParams({ receipt: paid.receiptNo, amt: String(amount), camp: campaign.title, ...(intl && { currency: intl.code }), ...utm });
    router.push(`/donate/thank-you?${query.toString()}`);
  };

  const tipLabel = `Support SikhAid (${tipPercent}%)`;

  return (
    <div className="dc-backdrop" style={donateCardStyle(campaign.donateColor, campaign.donateStyle)}>
      <div className="dc-card" role="dialog" aria-modal="true" aria-labelledby="dc-title">
        <header className="dc-head">
          <div>
            <p className="dc-towards">Donation Towards</p>
            <h2 className="dc-title" id="dc-title">{campaign.title}</h2>
            {isMonthly && (
              <p className="dc-monthly">
                Monthly donation ·{' '}
                <button type="button" onClick={() => setIsMonthly(false)}>Switch to one-time</button>
              </p>
            )}
            {campaign.donateHighlight && <p className="dc-highlight">{campaign.donateHighlight}</p>}
            {campaign.donateMessage && <p className="dc-message">{campaign.donateMessage}</p>}
          </div>
          <button type="button" className="dc-close" onClick={onClose} aria-label="Close donation card">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </header>

        <div className="dc-body">
          {step === 'details' ? (
            <>
              <TrustStrip intl={intl} />
              {student && (
                <div className="dc-student">
                  {student.img && <img src={student.img} alt="" />}
                  <div>
                    <small>You are adopting</small>
                    <b>{student.name}</b>
                    <span>{[student.grade, student.location].filter(Boolean).join(' · ')}</span>
                    <span className="dc-student-amt">{money(amount)}{suffix}{chosenTier ? ` · ${chosenTier.title}` : ''}</span>
                  </div>
                </div>
              )}
              {/* Adopt a Child: the amount was chosen before the child, so it shows in the panel above. */}
              {!askPassword && (
              <section>
                <div className="dc-amount-head">
                  <h3 className="dc-h">Choose an Amount</h3>
                  {intl && (
                    <select
                      className="dc-currency"
                      aria-label="Currency"
                      value={intl.code}
                      onChange={(e) => {
                        const next = currencyOf(e.target.value);
                        setAmountText(String(next.suggested));
                        setDonor((d) => ({ ...d, dial: DIAL_CODES[next.code] }));
                        onCurrency?.(next.code);
                      }}
                    >
                      {CURRENCY_CODES.map((code) => (
                        <option key={code} value={code}>{code} · {CURRENCIES[code].name}</option>
                      ))}
                    </select>
                  )}
                </div>
                {gifts && <p className="dc-gift-intro">{gifts.intro}</p>}
                <div className={`dc-amounts${gifts ? ' dc-tiers' : ''}${fixed ? ' dc-tiers-3' : ''}`}>
                  {fixed ? gifts.tiers.map((tier) => (
                    <button
                      key={tierKey(tier)}
                      type="button"
                      className="dc-amount dc-tier"
                      aria-pressed={pickedTier === tierKey(tier)}
                      onClick={() => {
                        setPickedTier(tierKey(tier));
                        setAmountText(String(tier.amount));
                        setErrors((current) => ({ ...current, amount: undefined }));
                      }}
                    >
                      {tierKey(tier) === gifts.suggested && <span className="dc-suggested">Suggested ✨</span>}
                      <span className="dc-tier-amt">{money(tier.amount)}{tier.monthly && <small className="dc-tier-per">/month</small>}</span>
                      <span className="dc-tier-title">{tier.title}</span>
                    </button>
                  )) : amounts.map((value) => {
                    const tier = gifts?.tiers.find((t) => t.amount === value);
                    return (
                      <button
                        key={value}
                        type="button"
                        className={`dc-amount${tier ? ' dc-tier' : ''}`}
                        aria-pressed={amount === value}
                        onClick={() => {
                          setAmountText(String(value));
                          setErrors((current) => ({ ...current, amount: undefined }));
                        }}
                      >
                        {value === suggestedAmount && <span className="dc-suggested">Suggested ✨</span>}
                        {tier ? (
                          <>
                            <span className="dc-tier-amt">{money(value)}</span>
                            <span className="dc-tier-title">{tier.title}</span>
                          </>
                        ) : money(value)}
                      </button>
                    );
                  })}
                </div>
                {chosenTier && (
                  <p className="dc-gift-impact" aria-live="polite">
                    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M19.5 12.6 12 20l-7.5-7.4A4.7 4.7 0 0 1 12 6.4a4.7 4.7 0 0 1 7.5 6.2Z" />
                      <path d="M12 6.4 9.6 9a1.6 1.6 0 0 0 2.3 2.3L13.5 10l2.4 2.4" />
                    </svg>
                    {chosenTier.line}
                  </p>
                )}
                {matchAmount > 0 && (
                  <div className="dc-match" aria-live="polite">
                    <div><small>You give</small><b>{money(amount)}</b></div>
                    <span aria-hidden="true">+</span>
                    <div><small>SikhAid adds</small><b>{money(matchAmount)}</b></div>
                    <span aria-hidden="true">=</span>
                    <div className="dc-match-total"><small>Child gets</small><b>{money(amount + matchAmount)}</b></div>
                  </div>
                )}
                <div className={`dc-amount-input ${errors.amount ? 'has-error' : ''}`}>
                  <span aria-hidden="true">{intl ? intl.symbol.trim() : '₹'}</span>
                  <input
                    id="dc-amount"
                    type="text"
                    inputMode="numeric"
                    aria-label={intl ? `Donation amount in ${intl.code}` : 'Donation amount in rupees'}
                    placeholder={fixed ? 'Or enter your own amount' : 'Enter amount'}
                    value={fixed && pickedTier ? '' : amountText}
                    onChange={(e) => {
                      setAmountText(e.target.value.replace(/[^0-9]/g, ''));
                      // SikhAid Siksha: a typed amount is a one-time gift of its own (no tab chosen).
                      if (fixed) setPickedTier('');
                      setErrors((current) => ({ ...current, amount: undefined }));
                    }}
                  />
                </div>
                {/* The minimum isn't shown up front, only as a small note once a lower amount is typed. */}
                {errors.amount ? (
                  <p className="dc-error">{errors.amount}</p>
                ) : amountText && amount < minAmount ? (
                  <p className="dc-min-note">Minimum amount {money(minAmount)}</p>
                ) : null}
              </section>
              )}

              <div className="dc-tip-row">
                <div className="dc-tip-left">
                  <label htmlFor="dc-tip-select" className="dc-tip-label">
                    Support SikhAid:
                  </label>
                  <div className="dc-tip-dropdown-wrap">
                    <select
                      id="dc-tip-select"
                      className="dc-tip-native-select"
                      aria-label="Support SikhAid percentage"
                      value={tipPercent}
                      onChange={(e) => setTipPercent(Number(e.target.value))}
                    >
                      {TIP_SLABS.map((slab) => (
                        <option key={slab.value} value={slab.value}>
                          {slab.label}
                        </option>
                      ))}
                    </select>
                    <span className="dc-tip-badge" aria-hidden="true">
                      <span className="dc-tip-pct">
                        {tipPercent === 0 ? 'No thanks' : `${tipPercent}%`}
                      </span>
                      <svg
                        className="dc-tip-arrow"
                        width="11"
                        height="11"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M6 9l6 6 6-6" />
                      </svg>
                    </span>
                  </div>
                </div>
                <div className="dc-tip-amount">
                  {money(tipAmount)}
                </div>
              </div>

              {!adoptFirst && (
              <section className="dc-details">
                <h3 className="dc-h">Donor Details</h3>
                <label className="dc-field" htmlFor="dc-name">
                  Full Name *
                  <input
                    id="dc-name"
                    type="text"
                    required
                    autoComplete="name"
                    placeholder="Enter name here..."
                    aria-required="true"
                    aria-invalid={Boolean(errors.name)}
                    value={donor.name}
                    onChange={(e) => updateDonor('name', e.target.value)}
                  />
                  {errors.name && <span className="dc-error">{errors.name}</span>}
                </label>
                <label className="dc-field" htmlFor="dc-email">
                  Email *
                  <input
                    id="dc-email"
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="Enter email here..."
                    aria-required="true"
                    aria-invalid={Boolean(errors.email)}
                    value={donor.email}
                    onChange={(e) => updateDonor('email', e.target.value)}
                  />
                  {errors.email && <span className="dc-error">{errors.email}</span>}
                </label>
                <label className="dc-field" htmlFor="dc-phone">
                  Phone Number *
                  <span className="dc-phone" aria-invalid={Boolean(errors.phone)}>
                    {intl ? (
                      <input
                        className="dc-phone-dial"
                        type="text"
                        inputMode="tel"
                        aria-label="Country code"
                        maxLength={5}
                        value={donor.dial}
                        onChange={(e) => updateDonor('dial', `+${e.target.value.replace(/[^0-9]/g, '')}`)}
                      />
                    ) : (
                      <span className="dc-phone-code">+91</span>
                    )}
                    <input
                      id="dc-phone"
                      type="tel"
                      required
                      autoComplete="tel-national"
                      inputMode="numeric"
                      maxLength={intl ? 14 : 10}
                      placeholder="Enter number here..."
                      aria-required="true"
                      value={donor.phone}
                      onChange={(e) => updateDonor('phone', e.target.value.replace(/[^0-9]/g, ''))}
                    />
                  </span>
                  {errors.phone && <span className="dc-error">{errors.phone}</span>}
                </label>
                {!intl && (
                <label className="dc-field" htmlFor="dc-pan">
                  <span className="dc-label-row">
                    PAN Number{panRequired ? ' *' : ''}
                    {panRequired ? (
                      <small style={{ color: 'var(--dc-error)' }}>Mandatory for {fmt(PAN_REQUIRED_FROM)} or more</small>
                    ) : (
                      <small style={{ color: 'var(--dc-muted)' }}>Mandatory only for {fmt(PAN_REQUIRED_FROM)}+</small>
                    )}
                  </span>
                  <input
                    id="dc-pan"
                    type="text"
                    className="dc-pan-input"
                    maxLength={10}
                    placeholder="Enter PAN number here..."
                    aria-required={panRequired}
                    aria-invalid={Boolean(errors.pan)}
                    value={donor.pan}
                    onChange={(e) => updateDonor('pan', e.target.value.toUpperCase())}
                  />
                  {errors.pan && <span className="dc-error">{errors.pan}</span>}
                </label>
                )}
                <label className="dc-check">
                  <input
                    type="checkbox"
                    checked={createAccount}
                    onChange={(e) => setCreateAccount(e.target.checked)}
                  />
                  {askPassword
                    ? 'Create my account to get updates about my child and download receipts'
                    : 'Create my free account to track donations and download receipts'}
                </label>
                {askPassword && createAccount && (
                  <label className="dc-field" htmlFor="dc-password">
                    Create a password *
                    <input
                      id="dc-password"
                      type="password"
                      autoComplete="new-password"
                      placeholder="At least 8 characters"
                      aria-invalid={Boolean(errors.password)}
                      value={accountPassword}
                      onChange={(e) => {
                        setAccountPassword(e.target.value);
                        setErrors((current) => ({ ...current, password: undefined }));
                      }}
                    />
                    {errors.password ? (
                      <span className="dc-error">{errors.password}</span>
                    ) : (
                      <small className="dc-hint">Your login ID is your email. You can also sign in with your phone number and a WhatsApp code.</small>
                    )}
                  </label>
                )}
                <label className="dc-check">
                  <input
                    type="checkbox"
                    checked={whatsappUpdates}
                    onChange={(e) => setWhatsappUpdates(e.target.checked)}
                  />
                  Send me campaign updates on WhatsApp
                </label>
              </section>
              )}
            </>
          ) : (
            <section className="dc-payment">
              <button type="button" className="dc-back" onClick={() => setStep('details')}>
                ← Back to details
              </button>
              {student && (
                <div className="dc-student">
                  {student.img && <img src={student.img} alt="" />}
                  <div>
                    <small>You are adopting</small>
                    <b>{student.name}</b>
                    <span>{[student.grade, student.school].filter(Boolean).join(' · ')}</span>
                  </div>
                </div>
              )}
              {recurring ? (
                <>
                  <h3 className="dc-h">Monthly Giving</h3>
                  <p className="dc-note">
                    In the next step you approve UPI AutoPay or your card for {money(total)} a month. The first month is
                    paid today, then the same amount goes on the same date every month. You get a receipt each month,
                    and you can stop any time from your UPI app or by contacting us.
                  </p>
                </>
              ) : (
              <>
              <h3 className="dc-h">Choose a Payment Method</h3>
              <div className="dc-methods" role="radiogroup" aria-label="Payment method">
                {(intl ? INTERNATIONAL_METHODS : PAYMENT_METHODS).map(([id, name, hint]) => (
                  <button
                    key={id}
                    type="button"
                    className="dc-method"
                    role="radio"
                    aria-checked={method === id}
                    onClick={() => setMethod(id)}
                  >
                    <span className="dc-radio" aria-hidden="true"></span>
                    <span>
                      <b>{name}</b>
                      <small>{hint}</small>
                    </span>
                  </button>
                ))}
              </div>
              </>
              )}
              {isMonthly && (
                <p className="dc-note">
                  Monthly giving of {money(total)} is set up on our secure monthly page with UPI AutoPay or a card
                  mandate. We remind you before each debit, and you can pause or cancel any time.
                </p>
              )}
            </section>
          )}
        </div>

        <footer className="dc-foot">
          <details className="dc-summary">
            <summary>
              <span>Donation Summary</span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M6 9l6 6 6-6" />
              </svg>
            </summary>
            <dl>
              <div>
                <dt>Your donation</dt>
                <dd>{money(amount)}{suffix}</dd>
              </div>
              <div>
                <dt>{tipLabel}</dt>
                <dd>{money(tipAmount)}</dd>
              </div>
              {step === 'payment' && extraAmount > 0 && (
                <div>
                  <dt>{offer?.offer === 'blanket' ? `Blankets × ${extraChoice.qty}` : `Langar × ${extraChoice.qty} (${extraChoice.qty * 5} people)`}</dt>
                  <dd>{money(extraAmount)}</dd>
                </div>
              )}
              {matchAmount > 0 && (
                <div className="dc-summary-match">
                  <dt>SikhAid adds (not charged)</dt>
                  <dd>{money(matchAmount)}{suffix}</dd>
                </div>
              )}
              <div className="dc-summary-total">
                <dt>Total</dt>
                <dd>{money(step === 'payment' ? payTotal : total)}{suffix}</dd>
              </div>
            </dl>
          </details>
          {payError && <p className="dc-pay-error" role="alert">{payError}</p>}
          <button
            type="button"
            className="dc-cta"
            onClick={step === 'details' ? (adoptFirst ? handleAdopt : handleContinue) : handlePay}
            disabled={paying}
          >
            {step === 'details' ? (adoptFirst ? 'Adopt Your Child Now' : 'Continue to Payment') : paying ? 'Opening secure payment…' : isMonthly ? 'Set up monthly giving' : recurring ? 'Start Monthly Giving' : 'Pay Securely'}
            <span className="dc-cta-total">{money(step === 'payment' ? payTotal : total)}{suffix}</span>
          </button>
          <p className="dc-protect">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3l8 3v6c0 4.6-3.4 8-8 9-4.6-1-8-4.4-8-9V6z" />
              <path d="M8.5 12l2.5 2.5 4.5-4.5" />
            </svg>
            SikhAid protects your donation
          </p>
        </footer>
        {offerOpen && offer && (
          <div className="dc-offer-backdrop" role="presentation">
            <div className="dc-offer" role="dialog" aria-modal="true" aria-labelledby="dc-offer-title">
              <img className="dc-offer-img" src={offer.image} alt={offer.imageAlt} />
              <div className="dc-offer-body">
                <h3 id="dc-offer-title">{offer.title}</h3>
                <p>{offer.text}</p>
                <p className="dc-offer-each">{offer.each}</p>
                <div className="dc-offer-qty" role="group" aria-label="How many">
                  <button type="button" aria-label="One less" onClick={() => setOfferQty((q) => Math.max(1, q - 1))} disabled={offerQty <= 1}>−</button>
                  <output aria-live="polite">{offerQty}</output>
                  <button type="button" aria-label="One more" onClick={() => setOfferQty((q) => Math.min(EXTRA_MAX_QTY, q + 1))} disabled={offerQty >= EXTRA_MAX_QTY}>+</button>
                </div>
                <p className="dc-offer-impact">{offer.impact(offerQty)} · <b>{fmt(offerQty * EXTRA_UNIT_PRICE)}</b></p>
                <button type="button" className="dc-cta" onClick={() => chooseOffer(true)}>
                  Yes, add it
                  <span className="dc-cta-total">{fmt(total + offerQty * EXTRA_UNIT_PRICE)}</span>
                </button>
                <button type="button" className="dc-offer-skip" onClick={() => chooseOffer(false)}>
                  No thanks, continue with {fmt(total)}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// Three reasons to give with confidence, at the top of the donation card (every campaign).
const TRUST_ICONS = {
  tax: <><path d="M12 3 4.5 6v5.2c0 4.6 3.2 8.4 7.5 9.8 4.3-1.4 7.5-5.2 7.5-9.8V6L12 3Z" /><path d="m8.8 12 2.2 2.2 4.2-4.4" /></>,
  lock: <><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7" /><path d="M12 14.6v2" /></>,
  receipt: <><path d="M6.5 3.5h11v17l-2.2-1.4-2.1 1.4-1.2-.8-1.2.8-2.1-1.4-2.2 1.4v-17Z" /><path d="M9.5 8.5h5M9.5 12h5M9.5 15.5h3" /></>,
  heart: <path d="M12 20s-7.5-4.4-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.6-7.5 10-7.5 10Z" />,
};

function TrustStrip({ intl }) {
  const min = Number(trust80g.minAmount) || 2000;
  const items = [
    intl
      ? { icon: 'heart', label: 'Registered trust', title: 'SikhAid Charitable Trust, serving since 2020' }
      : { icon: 'tax', label: '80G tax benefit', title: `80G tax benefit on donations of ${fmt(min)} and above` },
    { icon: 'lock', label: 'Secure payment', title: 'Payments are processed securely by Razorpay' },
    { icon: 'receipt', label: 'Instant receipt', title: 'Your receipt is ready right after you pay' },
  ];
  return (
    <ul className="dc-trust" aria-label="Why give with SikhAid">
      {items.map((item) => (
        <li key={item.icon} title={item.title}>
          <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            {TRUST_ICONS[item.icon]}
          </svg>
          {item.label}
        </li>
      ))}
    </ul>
  );
}

function DonationCardHost() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();

  const pageSlug = slugForPath(pathname) || searchParams.get('slug');
  // Only the international page uses other currencies; ?currency=GBP picks one (ads link with it).
  const currencyParam = searchParams.get('currency')?.toUpperCase();
  const currency = pathname === INTERNATIONAL_PATH ? (isCurrency(currencyParam) ? currencyParam : 'USD') : null;
  const donateParam = searchParams.get('donate');
  const isOpen = donateParam !== null;
  const found = bySlug(donateParam) || bySlug(pageSlug) || GENERAL_FUND;
  const theme = LANDING_THEMES[pathname?.replace(/\/$/, '')];
  // Only on the test site (/test/…) can a donation be ₹1; the main site keeps its minimum.
  const testMode = TEST_SITE.test(pathname || '');
  const themed = theme ? { ...found, ...theme } : found;
  const campaign = testMode ? { ...themed, minAmount: 1, testMode: true } : themed;

  // Remember UTM tags so they survive moving between pages and reach the donation record.
  useEffect(() => {
    const incoming = {};
    UTM_KEYS.forEach((key) => {
      const value = searchParams.get(key);
      if (value) incoming[key] = value;
    });
    const fbclid = searchParams.get('fbclid');
    if (fbclid) {
      try {
        sessionStorage.setItem(FBCLID_KEY, JSON.stringify({ id: fbclid.slice(0, 250), at: Date.now() }));
      } catch (e) {}
    }
    if (Object.keys(incoming).length === 0) return;
    try {
      sessionStorage.setItem(UTM_STORAGE_KEY, JSON.stringify(incoming));
    } catch (e) {}
  }, [searchParams]);

  // Every link to /donate on the site opens the card instead of leaving the page.
  useEffect(() => {
    const openCard = (url, linkSlug) => {
      const params = new URLSearchParams(window.location.search);
      Object.entries(readStoredUtm()).forEach(([key, value]) => {
        if (!params.has(key)) params.set(key, value);
      });
      const amount = url.searchParams.get('amount') || url.searchParams.get('amt');
      if (amount) params.set('amount', amount);
      if (url.hash === '#monthly' || url.searchParams.get('monthly')) params.set('monthly', '1');

      const linkCampaign = bySlug(linkSlug);
      const currentSlug = slugForPath(window.location.pathname) || params.get('slug');

      if (linkCampaign && linkCampaign.slug !== currentSlug) {
        params.delete('slug');
        params.set('donate', '1');
        const base = TEST_SITE.test(window.location.pathname) ? '/test' : '';
        router.push(`${base}/campaigns/${linkCampaign.slug}?${params.toString()}`);
        return;
      }
      params.set('donate', bySlug(currentSlug) ? '1' : 'general');
      window.history.pushState(null, '', `${window.location.pathname}?${params.toString()}`);
    };

    const onClick = (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = e.target.closest?.('a[href]');
      if (!link || link.target === '_blank') return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      const match = url.pathname.match(DONATE_LINK);
      if (!match || match[1]?.toLowerCase() === 'thank-you') return;
      e.preventDefault();
      e.stopPropagation();
      openCard(url, match[1]);
    };

    // Capture phase, so this runs before Next's <Link> starts a navigation.
    window.addEventListener('click', onClick, true);
    return () => window.removeEventListener('click', onClick, true);
  }, [router]);

  const closeCard = () => {
    const params = new URLSearchParams(window.location.search);
    // On an Adopt a Child page the chosen amount stays in the address (the page shows it).
    const adoptPage = /\/adopt\/?$/.test(window.location.pathname);
    CARD_PARAMS.filter((key) => !adoptPage || key === 'donate' || key === 'student').forEach((key) => params.delete(key));
    const query = params.toString();
    window.history.replaceState(null, '', query ? `${window.location.pathname}?${query}` : window.location.pathname);
  };

  if (!isOpen) return null;

  return (
    <DonationCard
      key={`${campaign.slug}-${searchParams.get('student') || ''}`}
      campaign={campaign}
      initialAmount={parseInt(searchParams.get('amount') || searchParams.get('amt'), 10) || 0}
      initialMonthly={searchParams.get('monthly') === '1'}
      initialPlan={searchParams.get('plan') || ''}
      student={(campaign.students || []).find((s) => s.id && s.id === searchParams.get('student') && !s.adopted) || null}
      onClose={closeCard}
      currency={currency}
      onCurrency={(code) => {
        const params = new URLSearchParams(window.location.search);
        params.set('currency', code);
        window.history.replaceState(null, '', `${window.location.pathname}?${params.toString()}`);
      }}
    />
  );
}

export default function DonationCardRoot() {
  return (
    <Suspense fallback={null}>
      <DonationCardHost />
    </Suspense>
  );
}
