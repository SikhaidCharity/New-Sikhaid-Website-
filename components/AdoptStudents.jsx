'use client';

import Link from 'next/link';
import { useState } from 'react';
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
  // Tap a child to choose them; then Continue to Payment opens the donation card for that child.
  const [chosenId, setChosenId] = useState('');
  const chosen = students.find((s) => s.id === chosenId && !s.adopted);
  const toPayment = () => chosen && router.push(withParams({ plan: keyOf(plan), amount: custom ? String(custom.amount) : '', student: chosen.id, donate: '1' }), { scroll: false });
  const amountLabel = (tier) => `${fmt(tier.amount)}${tier.monthly ? '/month' : ''}`;

  return (
    <main className="ad-page">
      <section className="ad-head">
        <div className="wrap">
          <nav className="ad-crumbs" aria-label="Breadcrumb">
            <Link href="/campaigns">Campaigns</Link>
            <span aria-hidden="true">/</span>
            <Link href={`/campaigns/${slug}`}>{campaign.title}</Link>
            <span aria-hidden="true">/</span>
            <span>Adopt a Child</span>
          </nav>
          <h1>Adopt a Child</h1>
          <p className="ad-sub">
            Choose a student and pay their tuition fees. Every child here wants to keep learning, and your support keeps them in the classroom.
          </p>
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
                <b>{amountLabel(tier)}</b>
                <span>{tier.title}</span>
              </button>
            ))}
          </div>
          <p className="ad-plan-line">{plan.line}</p>
          {campaign.stockPhotos && <p className="ad-note">Photos shown are representative.</p>}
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
                      aria-pressed={chosenId === s.id}
                      disabled={s.adopted}
                      onClick={() => setChosenId(chosenId === s.id ? '' : s.id)}
                    >
                      <span className="ad-photo">
                        {s.img ? <img src={s.img} alt={s.name} loading="lazy" /> : <span aria-hidden="true">{s.name.charAt(0)}</span>}
                        {s.adopted && <em className="ad-badge">Adopted</em>}
                        {chosenId === s.id && <em className="ad-badge ad-picked">✓ Selected</em>}
                      </span>
                      <span className="ad-body">
                        <b className="ad-name">{s.name}</b>
                        {facts && <span className="ad-facts">{facts}</span>}
                        {(s.school || s.location) && <span className="ad-where">📍 {[s.school, s.location].filter(Boolean).join(', ')}</span>}
                        {s.about && <span className="ad-about">{s.about}</span>}
                        <span className="ad-spacer" aria-hidden="true" />
                        <span className="ad-pick">{s.adopted ? 'Already adopted' : chosenId === s.id ? 'Selected' : `Select ${s.name.split(' ')[0]}`}</span>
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
        <div className="ad-bar" role="region" aria-label="Your chosen child">
          <div className="wrap ad-bar-in">
            {chosen.img && <img src={chosen.img} alt="" />}
            <div className="ad-bar-text">
              <small>You are adopting</small>
              <b>{chosen.name} · {amountLabel(plan)}</b>
            </div>
            <button type="button" className="btn btn-give ad-bar-cta" onClick={toPayment}>Continue to Payment</button>
          </div>
        </div>
      )}
    </main>
  );
}
