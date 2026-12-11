// Copied from js/core/attempts.js by tools/sync-functions.mjs. Edit the original, then run it again.
/*
 * Study attempts and approved references.
 * Each reply to a study is an attempt: when it came, who from, the body photo it used and the
 * renders it brought. Nothing from an attempt is thrown away; a render you don't want is marked
 * rejected (its variant link's role), and stays to look back on.
 * An approved reference is a photo or render you've accepted ("BODY-01 V3", "TR-02 front V2"),
 * primary or fallback. While approved the database refuses to delete, replace or re-kind it.
 */
export const REJECTED = 'rejected';
export const APPROVED_ROLES = { primary: 'Primary', fallback: 'Fallback' };

/** The attempts on a study, oldest first, numbered from 1. */
export function attemptsOf(studyId, data) {
  const byRef = new Map((data.assets || []).filter(a => a.ref_id).map(a => [a.ref_id, a]));
  const variants = new Map((data.study_variants || []).filter(v => v.study_id === studyId).map(v => [v.id, v]));
  const links = (data.asset_links || []).filter(l => !l.deleted && (variants.has(l.variant_id) || l.study_id === studyId));
  return (data.handoffs || []).filter(h => h.study_id === studyId && !h.deleted)
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || String(a.handoff_code).localeCompare(String(b.handoff_code)))
    .map((h, i) => {
      const renders = (data.assets || []).filter(a => !a.deleted && a.handoff_code === h.handoff_code).map(a => {
        const link = links.find(l => l.asset_id === a.id);
        return { a, link: link || null, variant: link?.variant_id ? variants.get(link.variant_id) : null, rejected: link?.role === REJECTED };
      });
      return { h, n: i + 1, author: h.author, canvas: h.canvas_ref ? byRef.get(h.canvas_ref) || { ref_id: h.canvas_ref, missing: true } : null, renders };
    });
}

/** Approved references, primary before fallback, then by label. */
export function approvedRefs(data) {
  return (data.assets || []).filter(a => !a.deleted && a.approved_label)
    .sort((a, b) => String(a.approved_label).localeCompare(String(b.approved_label), 'en', { numeric: true }) || (a.approved_role === 'fallback') - (b.approved_role === 'fallback'));
}

/** Why a photo can't be deleted or replaced right now, or '' when it can. */
export const lockedWhy = a => (a?.approved_label ? `${a.approved_label} is an approved reference. Unapprove it first.` : '');
