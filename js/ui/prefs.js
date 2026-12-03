/**
 * Small choices remembered on this device only: inches or centimetres, and the last way each
 * dimension was measured. Storage can be missing or throw (private browsing, previews), so every
 * use is guarded and falls back to memory.
 */
const memory = {};
const read = k => { try { return localStorage.getItem(k); } catch { return memory[k] ?? null; } };
const write = (k, v) => { memory[k] = v; try { localStorage.setItem(k, v); } catch { /* memory only */ } };

export const unit = () => (read('form:unit') === 'cm' ? 'cm' : 'in');
export const setUnit = u => write('form:unit', u === 'cm' ? 'cm' : 'in');

/** The kind of photo last added (fit, flat lay…), so the next one starts there. */
export const lastPhotoType = () => read('form:photoType');
export const rememberPhotoType = t => write('form:photoType', t);

/** The method last used for a dimension, so the next measurement starts there. */
export const lastMethod = dim => read(`form:method:${dim}`);
export const rememberMethod = (dim, method) => { if (method) write(`form:method:${dim}`, method); };

/** Where you are in a "work through a list" run, so you can carry on later. */
export const loadIntake = () => { try { return JSON.parse(read('form:intake') || 'null'); } catch { return null; } };
export const saveIntake = s => write('form:intake', JSON.stringify(s ?? null));
