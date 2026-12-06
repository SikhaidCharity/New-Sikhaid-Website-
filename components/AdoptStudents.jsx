'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { bySlug, fmt } from '@/lib/data';
import { GIFT_TIERS } from '@/lib/gift-tiers';
import './AdoptStudents.css';

const keyOf = (t) => t.key || String(t.amount);

// The list of students on a campaign's Adopt a Child page (students are added in the admin:
// Campaign → Students to Adopt). The amount picked here (or in the donation card) is what is paid.
export default function AdoptStudents({ slug }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const campaign = bySlug(slug);
  const gifts = GIFT_TIERS[slug];
  const tiers = gifts.tiers;
  // The amount chosen in the donation card: one of the tabs, or a typed amount (plan=custom&amount=…).
  const typed = searchParams.get('plan') === 'custom' ? parseInt(searchParams.get('amount'), 10) || 0 : 0;
  const custom = typed > 0 ? { key: 'custom', amount: typed, title: 'Your amount', line: 'A one-time gift towards this child\'s tuition fees' } : null;
  const plan = custom || tiers.find((t) => keyOf(t) === searchParams.get('plan')) || tiers.find((t) => keyOf(t) === gifts.suggested) || tiers[0];
  const students = (campaign.students || []).filter((s) => s.name);
  const open = students.filter((s) => !s.adopted).length;

  // Changes the URL only (the page stays put); the donation card reads plan / student from it.
  const withParams = (changes) => {
    const params = new URLSearchParams(window.location.search);
    Object.entries(changes).forEach(([key, value]) => (value ? params.set(key, value) : params.delete(key)));
    return `${window.location.pathname}?${params.toString()}`;
  };
  const choosePlan = (tier) => router.replace(withParams({ plan: keyOf(tier), amount: tier === custom ? String(tier.amount) : '' }), { scroll: false });
  // Tap a child (or Adopt <name>) to see their details; Continue to Payment there opens the donation card.
  const [chosenId, setChosenId] = useState('');
  const chosen = students.find((s) => s.id === chosenId && !s.adopted);
  const closeDetails = () => setChosenId('');
  const toPayment = () => {
    if (!chosen) return;
    const id = chosen.id;
    setChosenId('');
    router.push(withParams({ plan: keyOf(plan), amount: custom ? String(custom.amount) : '', student: id, donate: '1' }), { scroll: false });
  };
  // While the details are open: Escape closes them and the page behind doesn't scroll.
  useEffect(() => {
    if (!chosen) return undefined;
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => e.key === 'Escape' && setChosenId('');
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = before;
      window.removeEventListener('keydown', onKey);
    };
  }, [chosen]);
  const amountLabel = (tier) => `${fmt(tier.amount)}${tier.monthly ? '/month' : ''}`;

  return (
    <main className="ad-page">
      <section className="ad-head">
        <div className="wrap ad-head-grid">
          <div className="ad-head-text">
            <nav className="ad-crumbs" aria-label="Breadcrumb">
              <Link href="/campaigns">Campaigns</Link>
              <span aria-hidden="true">/</span>
              <Link href={`/campaigns/${slug}`}>{campaign.title}</Link>
              <span aria-hidden="true">/</span>
              <span>Adopt a Child</span>
            </nav>
            <span className="ad-eyebrow">{campaign.title} · Education Sponsorship</span>
            <h1>
              Adopt a Child.
              <br />
              <span>Keep them in school.</span>
            </h1>
            <p className="ad-sub">
              Pick a student below and pay their tuition fees. One sponsor can be the reason a child stays in the classroom.
            </p>
            <ol className="ad-steps" aria-label="How it works">
              <li><b>1</b>Choose your support</li>
              <li><b>2</b>Adopt a child</li>
              <li><b>3</b>Pay securely</li>
            </ol>
          </div>

          <div className="ad-head-side">
            {students.some((s) => s.img) && (
              <div className="ad-faces" aria-hidden="true">
                {students.filter((s) => s.img && !s.adopted).slice(0, 4).map((s) => (
                  <img key={s.id} src={s.img} alt="" />
                ))}
              </div>
            )}
            <div className="ad-support">
              <div className="ad-support-head">
                <b>Your support</b>
                <span>{open} {open === 1 ? 'child is' : 'children are'} waiting</span>
              </div>
              <div className={`ad-plans${custom ? ' has-custom' : ''}`} role="radiogroup" aria-label="How you want to pay">
                {[...tiers, ...(custom ? [custom] : [])].map((tier) => (
                  <button
                    key={keyOf(tier)}
                    type="button"
                    role="radio"
                    aria-checked={keyOf(tier) === keyOf(plan)}
                    className="ad-plan"
                    onClick={() => choosePlan(tier)}
                  >
                    <b>{fmt(tier.amount)}{tier.monthly && <small>/month</small>}</b>
                    <span>{tier.title}</span>
                  </button>
                ))}
              </div>
              <p className="ad-plan-line">{plan.line}</p>
            </div>
            {campaign.stockPhotos && <p className="ad-note">Photos shown are representative.</p>}
          </div>
        </div>
      </section>

      <section className="wrap ad-list-wrap">
        {students.length ? (
          <>
            <p className="ad-count">
              {open} {open === 1 ? 'student is' : 'students are'} waiting for a sponsor
            </p>
            <ul className="ad-grid">
              {students.map((s) => {
                const facts = [s.age && `${s.age} years`, s.grade].filter(Boolean).join(' · ');
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      className={`ad-card${s.adopted ? ' is-adopted' : ''}`}
                      disabled={s.adopted}
                      aria-label={s.adopted ? `${s.name}, already adopted` : `See ${s.name}'s details and adopt`}
                      onClick={() => setChosenId(s.id)}
                    >
                      <span className="ad-photo">
                        {s.img ? <img src={s.img} alt={s.name} loading="lazy" /> : <span aria-hidden="true">{s.name.charAt(0)}</span>}
                        {s.adopted && <em className="ad-badge">Adopted</em>}
                      </span>
                      <span className="ad-body">
                        <b className="ad-name">{s.name}</b>
                        {facts && <span className="ad-facts">{facts}</span>}
                        {(s.school || s.location) && <span className="ad-where">📍 {[s.school, s.location].filter(Boolean).join(', ')}</span>}
                        {s.about && <span className="ad-about">{s.about}</span>}
                        <span className="ad-spacer" aria-hidden="true" />
                        <span className="ad-pick">{s.adopted ? 'Already adopted' : `Adopt ${s.name.split(' ')[0]}`}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <div className="ad-empty">
            <p>Student profiles are being added. You can still support {campaign.title} today.</p>
            <Link className="btn btn-give" href={`/campaigns/${slug}?donate=1`}>Donate Now</Link>
          </div>
        )}
      </section>

      {chosen && (
        <div className="ad-modal-backdrop" onClick={closeDetails} role="presentation">
          <div className="ad-modal" role="dialog" aria-modal="true" aria-labelledby="ad-modal-name" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="ad-modal-close" onClick={closeDetails} aria-label="Close">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
            <div className="ad-modal-photo">
              {chosen.img ? <img src={chosen.img} alt={chosen.name} /> : <span aria-hidden="true">{chosen.name.charAt(0)}</span>}
            </div>
            <div className="ad-modal-body">
              <h2 id="ad-modal-name">{chosen.name}</h2>
              <dl className="ad-modal-facts">
                {chosen.age && <div><dt>Age</dt><dd>{chosen.age} years</dd></div>}
                {chosen.grade && <div><dt>Class</dt><dd>{chosen.grade}</dd></div>}
                {chosen.location && <div><dt>Place</dt><dd>{chosen.location}</dd></div>}
                {chosen.school && <div><dt>School</dt><dd>{chosen.school}</dd></div>}
              </dl>
              {chosen.about && <p className="ad-modal-about">{chosen.about}</p>}
              <div className="ad-modal-amount">
                <small>Your support</small>
                <b>{amountLabel(plan)} · {plan.title}</b>
              </div>
              <button type="button" className="btn btn-give ad-modal-cta" onClick={toPayment}>Continue to Payment</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
