import { mergeOffers, type Offer } from "../../shared/research";

/** Prices and results collected in this session. Kept in memory (and shown in the browser menu under Results). */
let offers: Offer[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const researchStore = {
  get(): Offer[] {
    return offers;
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
  add(incoming: Offer[]): number {
    const r = mergeOffers(offers, incoming);
    if (r.added) {
      offers = r.list;
      emit();
    }
    return r.added;
  },
  clear() {
    offers = [];
    emit();
  },
};
