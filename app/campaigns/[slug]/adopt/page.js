import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { allCampaigns, bySlug } from '@/lib/data';
import { GIFT_TIERS } from '@/lib/gift-tiers';
import AdoptStudents from '@/components/AdoptStudents';

// Adopt a Child: the students of a sponsorship campaign (SikhAid Siksha), each with a photo, name and
// details. Picking one opens the donation card for the amount chosen in the card's first step.
const adoptable = (camp) => camp && GIFT_TIERS[camp.slug]?.adopt;

export function generateStaticParams() {
  return allCampaigns.filter(adoptable).map((c) => ({ slug: c.slug }));
}

export async function generateMetadata({ params }) {
  const camp = bySlug((await params).slug);
  if (!adoptable(camp)) return { title: 'Campaigns | SikhAid Charitable Trust' };
  return {
    title: `Adopt a Child | ${camp.title} | SikhAid Charitable Trust`,
    description: `Choose a student to sponsor through ${camp.title}. Pay their tuition fees for a month, every month, or the full year.`,
  };
}

export default async function AdoptPage({ params }) {
  const camp = bySlug((await params).slug);
  if (!adoptable(camp)) notFound();
  return (
    <Suspense fallback={<div className="wrap" style={{ padding: '60px 20px', textAlign: 'center' }}>Loading students...</div>}>
      <AdoptStudents slug={camp.slug} />
    </Suspense>
  );
}
