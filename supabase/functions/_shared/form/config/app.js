// Copied from js/config/app.js by tools/sync-functions.mjs. Edit the original, then run it again.
/** Tunable values and lists. Nothing here touches the page or storage. */
export const SCHEMA_VERSION = 1;
/** Shown in Settings and error reports; bump together with CACHE in sw.js for every live release. */
export const APP_VERSION = 'form-v11';
export const APP_NAME = 'FORM';

/** Statuses a garment can have, in the order the Closet shows them. */
export const STATUSES = {
  owned: 'Owned', arriving: 'Arriving', wishlist: 'Wishlist',
  to_sell: 'To sell', sold: 'Sold', donated: 'Donated', archived: 'Archived',
};
/** The Closet's status tabs. "Past" gathers everything no longer in the wardrobe. */
export const STATUS_TABS = [
  { key: 'owned', label: 'Owned', statuses: ['owned', 'to_sell'] },
  { key: 'arriving', label: 'Arriving', statuses: ['arriving'] },
  { key: 'wishlist', label: 'Wishlist', statuses: ['wishlist'] },
  { key: 'past', label: 'Past', statuses: ['sold', 'donated', 'archived'] },
];

export const ALTERATION_STATUSES = {
  proposed: 'Proposed', scheduled: 'Scheduled', done: 'Done', validated: 'Checked after washing',
};

/** Parts that can be switched off while they're being built. A missing photo counts as a gap only when photos are on. */
export const FEATURES = { photos: true };

export const LIMITS = {
  name: 80, brand: 60, size: 20, colour: 40, season: 20, url: 400, notes: 2000, raw: 2000,
  source: 120, description: 200, maxMm: 5000, maxQty: 99,
};
