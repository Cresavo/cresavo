import { describe, expect, it } from "vitest";
import { moveState } from "@/concept/booking/move-state";
import { publicBookingView } from "@/concept/booking/public-booking-view";
import { publicSalonView } from "@/concept/booking/public-projection";
import { openSlots } from "@/concept/booking/suggest";
import { createDemoState } from "@/concept/data/generate";
import type { Booking, DemoState } from "@/concept/data/types";
import { salonClock } from "@/concept/tools/clock";

// The booking link can still move a visit whose treatment the owner hid or
// deleted after it was booked (#235). Fictional salon, fixed clock.

const NOW = new Date("2026-11-16T10:00:00+01:00");
const base = createDemoState("2026-11-16");
const service = base.services[0];
const staffId = service.staffIds[0];
const ID = "b-moving";
const visit: Booking = {
  id: ID, customerId: base.customers[0].id, staffId, serviceId: service.id, date: "2026-11-24", start: 600, duration: service.duration,
  price: service.price, status: "booked", source: "online", bufferAfter: 15,
  protection: { terms: { version: 1, freeHours: 24, latePercent: 0, noShowPercent: 0, currency: "SEK", priceMinor: 50000, depositMinor: 0 } },
};
const other = base.services.find((s) => s.id !== service.id)!;
const clock = { ...salonClock(NOW), instant: NOW.getTime() };

function linkPage(doc: DemoState) {
  const view = publicBookingView(doc, visit, NOW.getTime());
  return { view, state: moveState(publicSalonView(doc, NOW), view, ID) };
}
const withVisit = (over: Partial<DemoState>): DemoState => ({ ...base, ...over, bookings: [visit] });

describe("moving a visit whose treatment is gone from the booking page", () => {
  it("still offers times for a hidden treatment, with the visit's own staff and length", () => {
    const doc = withVisit({ services: base.services.map((s) => (s.id === service.id ? { ...s, hidden: true } : s)) });
    const { view, state } = linkPage(doc);
    expect(view.moveWith).toEqual({ staffIds: service.staffIds, resourceIds: service.resourceIds ?? [] });
    expect(state.services.some((s) => s.id === service.id)).toBe(false);
    const slots = openSlots(state, service.id, "2026-11-24", clock, { ignoreId: ID });
    expect(slots.length).toBeGreaterThan(0);
    expect(slots.every((slot) => service.staffIds.includes(slot.staffId))).toBe(true);
    expect(slots.some((slot) => slot.start === visit.start && slot.staffId === staffId)).toBe(true);
    // A new booking of the hidden treatment is still not offered.
    expect(openSlots(state, service.id, "2026-11-24", clock)).toEqual([]);
  });

  it("still offers times for a deleted treatment and keeps every other visit's time taken", () => {
    const busy: Booking = { ...visit, id: "b-other", customerId: base.customers[1].id, serviceId: other.id, start: 780, duration: 60, bufferAfter: 0, protection: undefined };
    const doc: DemoState = { ...base, services: base.services.filter((s) => s.id !== service.id), retiredServices: [service], bookings: [visit, busy] };
    const { view, state } = linkPage(doc);
    expect(view.moveWith?.staffIds).toEqual(service.staffIds);
    const slots = openSlots(state, service.id, "2026-11-24", clock, { ignoreId: ID, staffId });
    expect(slots.length).toBeGreaterThan(0);
    // No time for this person overlaps the other visit, the moving visit's clean-up included.
    expect(slots.some((slot) => slot.start + visit.duration + 15 > 780 && slot.start < 840)).toBe(false);
  });

  it("sends nothing extra while the treatment is still offered, or once the visit can no longer be moved", () => {
    expect(publicBookingView(withVisit({}), visit, NOW.getTime()).moveWith).toBeUndefined();
    const hidden = withVisit({ services: base.services.map((s) => (s.id === service.id ? { ...s, hidden: true } : s)) });
    expect(publicBookingView(hidden, { ...visit, protection: undefined }, NOW.getTime()).moveWith).toBeUndefined();
    // Other bookings' hidden treatments never reach the page.
    expect(publicSalonView(hidden, NOW).services.some((s) => s.id === service.id)).toBe(false);
  });
});
