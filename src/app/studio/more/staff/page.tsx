"use client";

import { useLocale } from "@/app/components/locale-provider";
import { addDays } from "@/concept/data/dates";
import { t, tc } from "@/concept/i18n";
import { formatMoney, formatNumber } from "@/concept/i18n/format";
import { staffLine } from "@/concept/i18n/salon-eko-copy";
import { dayBookings, revenueSplit, utilisation } from "@/concept/selectors";
import { CalendarFeed, useCalendarFeeds } from "@/concept/studio/more/calendar-feed";
import { StaffSchedule } from "@/concept/studio/ops/staff-schedule";
import { MorePage } from "@/concept/studio/more/more-page";
import { useStudio } from "@/concept/studio/use-studio";
import { Card } from "@/concept/ui/card";
import { StaffAvatar } from "@/concept/ui/avatar";

export default function StaffPage() {
  const { state, today } = useStudio();
  const monthStart = `${today.slice(0, 7)}-01`;
  const revenue = revenueSplit(state, today, monthStart, "staffId");
  const feeds = useCalendarFeeds();
  const language = useLocale();

  return (
    <MorePage title={t("nav.staff")} subtitle={t("staff.subtitle")}>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-6">
        {state.staff.map((person) => {
          const busy = utilisation(state, today, 7, person.id);
          let week = 0;
          for (let i = 0; i < 7; i++) week += dayBookings(state, addDays(today, i), person.id).length;
          return (
            <Card key={person.id} className="space-y-5 p-5">
              <div className="flex items-center gap-4">
                <StaffAvatar person={person} size="lg" />
                <div className="min-w-0">
                  <p className="text-lg font-semibold">{person.firstName} {person.lastName}</p>
                  {staffLine(person, language) && <p className="text-sm text-text-secondary">{staffLine(person, language)}</p>}
                </div>
              </div>
              <p className="max-w-reading text-sm">{person.bio}</p>
              <StaffSchedule person={person} />
              <div className="grid gap-3 border-t border-hairline pt-4 text-sm min-[320px]:grid-cols-3">
                <div>
                  <p className="text-text-secondary">{t("staff.next7")}</p>
                  <p className="font-semibold">{tc("calendar.bookingCount", week)}</p>
                </div>
                <div>
                  <p className="text-text-secondary">{t("staff.booked")}</p>
                  <p className="font-semibold">{t("format.percent", { value: formatNumber(busy * 100) })}</p>
                </div>
                <div>
                  <p className="text-text-secondary">{t("staff.thisMonth")}</p>
                  <p className="font-semibold">{formatMoney(revenue.find((r) => r.id === person.id)?.total ?? 0)}</p>
                </div>
              </div>
              <div>
                <p className="mb-1 text-sm text-text-secondary">{t("staff.services")}</p>
                <p className="text-sm">{state.services.filter((s) => s.staffIds.includes(person.id)).map((s) => s.name).join(", ")}</p>
              </div>
              {/* Only when this server hands out calendar links: "switched off" is nothing the owner can act on. */}
              {feeds?.[person.id] && <CalendarFeed name={person.firstName} path={feeds[person.id]} />}
            </Card>
          );
        })}
      </div>
    </MorePage>
  );
}
