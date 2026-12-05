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
      { amount: 2400, title: 'Warm 3 children', line: 'Three little ones stay warm all winter' },
      { amount: 5000, title: 'Warm 7 children', line: 'Seven children in an ashram or slum get through the winter warm' },
    ],
  },
};

// The campaign's own, or the one it is a test / ad copy of.
export const giftTiersFor = (campaign) => GIFT_TIERS[campaign?.slug] || GIFT_TIERS[campaign?.testOf] || null;
