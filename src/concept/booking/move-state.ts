import type { DemoState, Resource, Service, StaffId } from "../data/types";
import { findService } from "../selectors";
import type { PublicBookingView } from "./public-booking-view";

const BUSY_BLOCK = /^busy-/;

/**
 * The booking page's salon as the booking link sees it while moving one visit. The page's busy time at this visit
 * becomes the visit itself, under its own reference and treatment, so the time picker leaves it out and keeps its
 * length and timing. A treatment the page no longer offers (hidden or deleted since) is stood in for from the link's
 * `moveWith`, as a retired treatment that is never offered for new bookings. The server checks every move again.
 */
export function moveState(salon: DemoState, view: PublicBookingView, id: string): DemoState {
  const bookings = salon.bookings.map((b) => BUSY_BLOCK.test(b.id) && b.staffId === view.staffId && b.date === view.date && b.start === view.start && b.duration === view.duration
    ? { ...b, id, serviceId: view.serviceId } : b);
  if (!view.moveWith || findService(salon, view.serviceId)) return { ...salon, bookings };
  const standIn: Service = {
    id: view.serviceId, name: view.treatment, category: "", staffIds: view.moveWith.staffIds as StaffId[], duration: view.duration,
    price: 0, description: "", recallWeeks: 0, resourceIds: view.moveWith.resourceIds, hidden: true,
  };
  // A room or chair only this treatment uses is not on the page; the busy times that hold it still name it.
  const resources: Resource[] = view.moveWith.resourceIds.filter((resource) => !salon.resources.some((r) => r.id === resource))
    .map((resource) => ({ id: resource, name: "", kind: "room" }));
  return { ...salon, bookings, retiredServices: [...salon.retiredServices, standIn], resources: [...salon.resources, ...resources] };
}
