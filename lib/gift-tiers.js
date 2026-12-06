// Amount buttons that say what each gift does, on the Mission Garmahat campaigns' donation cards. Every other campaign
// keeps the plain amount buttons (DonationCard AMOUNTS, or the amounts set in the admin).
// title: under the amount on the button. line: shown in the box below once that amount is chosen.
export const GIFT_TIERS = {
  'mission-garmahat': {
    intro: 'Every donation will go towards helping families in the winter.',
    suggested: 3000,
    tiers: [
      { amount: 800, title: 'Warm 1 elder', line: 'An elder sleeps warm this winter' },
      { amount: 1600, title: 'Warm 2 elders', line: 'Two elders stop shivering at night' },
      { amount: 3000, title: 'Mother and child', line: 'A mother and child stay warm all winter' },
      { amount: 6000, title: 'Warm a family', line: 'A whole family gets through the winter warm' },
    ],
  },
  'mission-garmahat-children': {
    intro: 'Every donation will go towards keeping children warm this winter.',
    suggested: 1600,
    tiers: [
      { amount: 800, title: 'Warm 1 child', line: 'A child sleeps warm through the winter' },
      { amount: 1600, title: 'Warm 2 children', line: 'Two children stop shivering at night' },
      { amount: 3000, title: 'Warm 5 children', line: 'Five little ones stay warm all winter' },
      { amount: 6000, title: 'Warm 10 children', line: 'Ten children in an ashram or slum get through the winter warm' },
    ],
  },
  // SikhAid Siksha: three fixed choices only (no typed amount). match: true would show "SikhAid adds the same".
  // Two tiers share ₹2,000, so each has a key. plan is saved on the donation for the admin.
  'sikhaid-siksha': {
    intro: 'Choose how you would like to pay a child\'s tuition fees.',
    fixed: true,
    // The donor picks a student on the campaign's Adopt a Child page (campaign.students) before paying.
    adopt: true,
    suggested: 'yearly',
    tiers: [
      { key: 'month', plan: 'one-month', amount: 2000, title: '1 month fees', line: 'One month of tuition paid for a child' },
      { key: 'monthly', plan: 'monthly', monthly: true, amount: 2000, title: 'Every month', line: 'Monthly giving by UPI AutoPay or card. The first month is paid today, then ₹2,000 every month until you stop it' },
      { key: 'yearly', plan: 'yearly', amount: 24000, title: 'Full year', line: 'A whole year of tuition for a child' },
    ],
  },
};

// The campaign's own, or the one it is a test / ad copy of.
export const giftTiersFor = (campaign) => GIFT_TIERS[campaign?.slug] || GIFT_TIERS[campaign?.testOf] || null;
