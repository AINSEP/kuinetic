// Composition safety — claims, overlap, additive rescue and conflict detection — is host-free and
// lives in `src/shared/composition/channels.ts`; this file re-exports it so every existing import
// path is unchanged. The compile planner (`compile.ts`) stays here and keeps its order.
export * from '../shared/composition/channels.js'
