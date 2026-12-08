import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { createDemoState } from "@/concept/data/generate";
import type { DemoState } from "@/concept/data/types";
import { t, type MessageKey } from "@/concept/i18n";
import { SellPackageSheet } from "@/concept/studio/packages/sell-sheet";
import { WeekSheet } from "@/concept/studio/ops/week-sheet";

const today = "2026-11-16";
const base = createDemoState(today);
let state = base;
vi.mock("@/concept/studio/use-studio", () => ({ useStudio: () => ({ state, today, minutes: 540 }) }));

beforeEach(() => { state = base; });

it.each([
  ["treatments", { services: [] }, "packages.needsTreatment", "/studio/more/services"],
  ["customers", { customers: [] }, "packages.needsCustomer", "/studio/customers/import"],
] satisfies [string, Partial<DemoState>, MessageKey, string][])("names the missing %s before offering a package sale", (_, patch, message, href) => {
  state = { ...base, ...patch };
  const html = renderToStaticMarkup(createElement(SellPackageSheet, { onClose: vi.fn() }));
  expect(html).toContain(t(message));
  expect(html).toContain(`href="${href}"`);
  expect(html).not.toContain(t("packages.sellConfirm"));
});

it("locks a day the salon is closed and points the owner to opening hours", () => {
  const person = { ...base.staff[0], week: { ...base.staff[0].week, 0: null } };
  state = { ...base, salon: { ...base.salon, hours: { ...base.salon.hours, 0: null } } };
  const html = renderToStaticMarkup(createElement(WeekSheet, { person, onClose: vi.fn() }));
  expect(html).toMatch(/role="switch"[^>]*disabled=""/);
  expect(html).toContain(t("schedule.closedDays").replaceAll("'", "&#x27;"));
  expect(html).toContain('href="/studio/more/settings/hours"');
});
