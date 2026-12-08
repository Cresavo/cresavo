"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { defaultPrefill, draftLink, latestPoster, latestSignOff, newDraft, posterToSave, selectedCopy, withLibraryPhoto, type Draft } from "../../campaigns/draft";
import { prefillFromQuery, startFromQuery } from "../../campaigns/prefill";
import { addDays } from "../../data/dates";
import type { DateKey } from "../../data/types";
import { t } from "../../i18n";
import { currentState, dispatchWithLog } from "../../store";
import { Button } from "../../ui/button";
import { cx } from "../../ui/cx";
import { showToast } from "../../ui/toast";
import { BackLink } from "../back-link";
import { PageHeader } from "../page-header";
import { useStudio } from "../use-studio";
import { OfferStep } from "./offer-step";
import { PosterStep } from "./poster-step";
import { PublishStep } from "./publish-step";
import { TextsStep } from "./texts-step";
import { showUndoToast } from "../log/undo-toast";

const STEPS = ["offer", "texts", "poster", "publish"] as const;
type Step = (typeof STEPS)[number];

/** From offer to published campaign in four short steps. Opens filled in from a holiday, an offer or a command. */
export function CampaignStudio() {
  const { state, today } = useStudio();
  const router = useRouter();
  const query = useSearchParams();
  const [draft, setDraft] = useState<Draft>(() => withLibraryPhoto(
    newDraft((query && prefillFromQuery(query, state, today)) ?? defaultPrefill(state, query ? startFromQuery(query, today) : today), latestPoster(state), latestSignOff(state)), query?.get("photo")));
  const [step, setStep] = useState<Step>("offer");
  const index = STEPS.indexOf(step);
  // A patch can depend on the latest draft, so changes that finish late (a photo still decoding) never undo newer ones.
  const change = (patch: Partial<Draft> | ((current: Draft) => Partial<Draft>)) =>
    setDraft((current) => ({ ...current, ...(typeof patch === "function" ? patch(current) : patch) }));

  const publish = (publishOn: DateKey) => {
    const logId = dispatchWithLog({
      type: "campaign/launch",
      today,
      campaign: {
        name: draft.name.trim(),
        serviceIds: draft.serviceIds,
        discountPercent: draft.discountPercent,
        from: draft.from,
        to: draft.to,
        channels: draft.channels,
        holidayId: draft.holidayId,
        publishOn,
        copy: selectedCopy(draft),
        signOff: draft.signOff,
        poster: posterToSave(state, draft),
        link: draftLink(state, draft),
      },
    });
    const created = currentState()?.campaigns[0];
    if (logId === false || !created) return showToast(t("command.failed"));
    showUndoToast(publishOn <= today ? t("campaigns.publish.done", { name: created.name }) : t("campaigns.publish.scheduled", { name: created.name }), logId);
    router.push(`/studio/more/campaigns/${created.id}`);
  };

  return (
    <>
      <PageHeader
        title={t("campaigns.studio.title")}
        subtitle={t("campaigns.studio.subtitle")}
        back={<BackLink href="/studio/more/campaigns" label={t("nav.campaigns")} />}
      />
      <div className="md:max-w-form">
        <ol className="mb-6 flex flex-wrap gap-2" aria-label={t("campaigns.studio.steps")}>
          {STEPS.map((name, i) => (
            <li key={name} className="max-w-full">
              <Button variant="tertiary" size="sm"
                aria-current={i === index ? "step" : undefined}
                disabled={i > index}
                onClick={() => setStep(name)}
                className={cx(
                  i === index ? "bg-action-bg text-text ring-1 ring-inset ring-action" : i < index ? "bg-action-bg text-text" : "bg-surface-2 text-text-secondary",
                )}
              >
                {i < index ? <Check size={15} /> : <span className="tabular-nums">{i + 1}</span>}
                <span>{t(`campaigns.step.${name}`)}</span>
              </Button>
            </li>
          ))}
        </ol>

        <div className="pb-6">
          {step === "offer" && <OfferStep state={state} today={today} draft={draft} onChange={change} />}
          {step === "texts" && <TextsStep state={state} draft={draft} onChange={change} />}
          {step === "poster" && <PosterStep state={state} draft={draft} onChange={change} />}
          {step === "publish" && (
            <PublishStep
              state={state}
              today={today}
              draft={draft}
              scheduleDefault={draft.from > today ? draft.from : addDays(today, 1)}
              onChange={change}
              onPublish={publish}
            />
          )}
        </div>

        {step !== "publish" && (
          <div className={cx("flex flex-wrap gap-2 border-t border-hairline pt-4", index > 0 && "sm:justify-end")}>
            {index > 0 && (
              <Button variant="secondary" size="lg" width="responsive" icon={<ArrowLeft size={18} />} onClick={() => setStep(STEPS[index - 1])}>
                {t("common.back")}
              </Button>
            )}
            <Button size="lg" width="responsive" disabled={!draft.name.trim()} onClick={() => setStep(STEPS[index + 1])}>
              {t(`campaigns.next.${STEPS[index + 1] as "texts" | "poster" | "publish"}`)}
              <ArrowRight size={18} />
            </Button>
          </div>
        )}
        {step === "publish" && (
          <div className="border-t border-hairline pt-4">
            <Button variant="secondary" size="lg" width="responsive" icon={<ArrowLeft size={18} />} onClick={() => setStep("poster")}>{t("common.back")}</Button>
          </div>
        )}
      </div>
    </>
  );
}
