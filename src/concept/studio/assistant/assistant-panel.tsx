"use client";

import { lazy, Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowUp, Mic, SquarePen, Volume2, VolumeX } from "lucide-react";
import type { Message } from "../../assistant/thread";
import { useSpeech } from "../../command/use-speech";
import { t } from "../../i18n";
import { useLabFlag } from "../../labs/flags";
import { isBookingOrPaymentAction } from "../../support/action-reference";
import { ActionFailure } from "../../ui/action-failure";
import { Button, IconButton } from "../../ui/button";
import { Textarea } from "../../ui/controls";
import { Sheet } from "../../ui/sheet";
import { cx } from "../../ui/cx";
import { replyUndoBlockReason } from "./reply-actions";
import { ReplyCardView, type CardActions } from "./reply-card";
import { canSpeak, stopSpeaking } from "./speak";
import { withDictation } from "./dictation";
import { closeAssistant, setSpeak, takeListen, takePendingQuestion } from "./thread-store";
import { useAssistant } from "./use-assistant";
import { undoBlockMessageKey } from "../log/undo-toast";
import { useStudio } from "../use-studio";
import { ConversationBar } from "./conversation-bar";
import { holdListenRequest, INACTIVE_TALK, type TalkControls } from "./talk-controls";

const VoiceSession = lazy(() => import("./voice-session"));

/** The conversation with the assistant: full screen on phones, a side panel on larger screens. */
export function AssistantPanel() {
  const { state } = useStudio();
  const assistant = useAssistant();
  const labOn = useLabFlag("voiceAssistant");
  const view = (talk: TalkControls) => <AssistantPanelView assistant={assistant} talk={talk} />;
  // The spoken-conversation hook and recogniser stay out of the studio bundle until the Labs switch is on.
  if (!labOn) return view(INACTIVE_TALK);
  return (
    <Suspense fallback={view(INACTIVE_TALK)}>
      <VoiceSession send={assistant.send} assistantOn={state.modules.assistant} open={assistant.thread.open} role={assistant.role}>
        {view}
      </VoiceSession>
    </Suspense>
  );
}

function AssistantPanelView({ assistant, talk }: { assistant: ReturnType<typeof useAssistant>; talk: TalkControls }) {
  const { thread } = assistant;
  // In a spoken conversation the speaker button mutes that conversation; the saved choice is for typed replies.
  const speaking = talk.active ? !talk.muted : thread.speak;
  return (
    <Sheet
      variant="side"
      open={thread.open}
      onClose={closeAssistant}
      title={t("assistant.title")}
      headerActions={<>
        {canSpeak() && (
          <IconButton
            label={speaking ? t("assistant.speakOff") : t("assistant.speakOn")}
            aria-pressed={speaking}
            onClick={() => {
              if (talk.active) return talk.setMuted(!talk.muted);
              if (thread.speak) stopSpeaking();
              setSpeak(!thread.speak);
            }}
          >
            {speaking ? <Volume2 size={18} aria-hidden /> : <VolumeX size={18} aria-hidden />}
          </IconButton>
        )}
        {thread.messages.length > 0 && (
          <IconButton label={t("assistant.new")} onClick={assistant.newConversation}>
            <SquarePen size={18} aria-hidden />
          </IconButton>
        )}
      </>}
    >
      <PanelBody key={assistant.role} assistant={assistant} talk={talk} />
    </Sheet>
  );
}

function PanelBody({ assistant: plain, talk }: { assistant: ReturnType<typeof useAssistant>; talk: TalkControls }) {
  // A tap on a card while a reply is read aloud cuts the reading short: what is said never stands for the tap.
  const assistant = talk.active ? withQuiet(plain, talk.interrupt) : plain;
  const { thread, send } = assistant;
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const speech = useSpeech({
    onText: (heard) => {
      // With a typed draft, the spoken words join it in the box to be read over and sent by hand.
      if (text.trim()) {
        setText(withDictation(text, heard));
        input.current?.focus();
        return;
      }
      setText("");
      send(heard, "voice");
    },
  });
  const { start: startListening } = speech;

  useEffect(() => stopSpeaking, []);

  useEffect(() => {
    const question = takePendingQuestion();
    if (question) send(question);
    // The dialog opens (and focuses its first button) after this effect: the message box takes focus once it has.
    else if (!thread.listen) window.setTimeout(() => input.current?.focus(), 0);
    // Only when the panel opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const labOn = useLabFlag("voiceAssistant");
  // The header microphone can ask to listen after the panel is already open.
  useEffect(() => {
    if (!thread.listen) return;
    // The Suspense fallback still uses inactive talk: leave the request pending
    // and do not start the one-phrase microphone until VoiceSession is ready.
    if (holdListenRequest(labOn, talk.enabled)) return;
    if (!takeListen()) return;
    if (talk.enabled) talk.start();
    else startListening();
  }, [thread.listen, labOn, talk.enabled, talk.start, startListening]);

  useEffect(() => {
    if (thread.messages.length) end.current?.scrollIntoView({ block: "end" });
  }, [thread.messages.length]);

  /** Edit on a proposal: the owner's words come back into the box to be changed and sent again. */
  const edit = (id: string) => {
    const words = assistant.edit(id);
    if (words === null) return;
    setText(words);
    input.current?.focus();
  };

  const listening = speech.listening || talk.listening;
  const interim = speech.interim || talk.interim;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    send(text);
    setText("");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* A link in a reply leads to another page: the panel steps aside. */}
      <div
        role="log"
        aria-live="polite"
        aria-label={t("assistant.conversation")}
        onClick={(event) => {
          if ((event.target as HTMLElement).closest("a[href]")) closeAssistant();
        }}
        className="no-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4"
      >
        {thread.messages.map((message) => (
          <MessageView key={message.id} message={message} assistant={assistant} onEdit={() => edit(message.id)} />
        ))}
        {!thread.messages.length && (
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-text-secondary">{t("command.try")}</p>
            <FollowUps items={assistant.examples} onPick={send} />
          </div>
        )}
        <div ref={end} />
      </div>

      <form onSubmit={submit} className="ui-action-bar border-t border-hairline bg-surface px-3 pt-3">
        <ConversationBar talk={talk} />
        <div className="flex items-end gap-1 rounded-md bg-surface p-1 ring-1 ring-input-border focus-within:ring-2 focus-within:ring-focus">
          <Textarea
            variant="composer"
            ref={input}
            rows={1}
            value={listening ? withDictation(speech.listening ? text : "", interim) : text}
            readOnly={listening}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) submit(event);
            }}
            placeholder={listening ? t("command.listening") : t("assistant.placeholder")}
            aria-label={t("assistant.message")}
            enterKeyHint="send"
            className="max-h-32"
          />
          {speech.supported && !talk.enabled && (
            <IconButton
              label={t("command.voice")}
              aria-pressed={speech.listening}
              onClick={speech.toggle}
              className={cx(speech.listening && "bg-action-bg motion-safe:animate-pulse")}
            >
              <Mic size={18} aria-hidden />
            </IconButton>
          )}
          {talk.enabled && <ConversationMic talk={talk} />}
          <IconButton type="submit" label={t("assistant.send")} variant="primary" disabled={!text.trim()}>
            <ArrowUp size={18} aria-hidden />
          </IconButton>
        </div>
      </form>
    </div>
  );
}

const MIC_LABEL = { off: "assistant.voice.start", ended: "assistant.voice.start", listening: "assistant.voice.stopLabel", thinking: "assistant.voice.stopLabel", speaking: "assistant.voice.interrupt" } as const;

/** The microphone of a spoken conversation: starts it, interrupts a reply being read, or stops it. */
function ConversationMic({ talk }: { talk: TalkControls }) {
  return (
    <IconButton label={t(MIC_LABEL[talk.phase])} aria-pressed={talk.active} onClick={talk.press} className={cx(talk.phase === "listening" && "bg-action-bg")}>
      <Mic size={18} aria-hidden />
    </IconButton>
  );
}

/** The panel's actions, each first stopping a reply that is being read aloud. */
function withQuiet(assistant: ReturnType<typeof useAssistant>, quiet: () => void): ReturnType<typeof useAssistant> {
  return {
    ...assistant,
    approve: (...args) => (quiet(), assistant.approve(...args)),
    decline: (...args) => (quiet(), assistant.decline(...args)),
    pick: (...args) => (quiet(), assistant.pick(...args)),
  };
}

function cardActions(assistant: ReturnType<typeof useAssistant>, id: string, undoId?: string, onEdit?: () => void): CardActions {
  return {
    onUndo: undoId ? () => assistant.undoReply(id, undoId) : undefined,
    onEdit,
    onApprove: (proposal) => assistant.approve(id, proposal),
    onDecline: () => assistant.decline(id),
    onPick: (choice) => assistant.pick(id, choice),
    onRemember: (item) => assistant.remember(id, item),
    onRoutine: (routine, keep) => (keep ? assistant.keepRoutine(id, routine) : assistant.skipRoutine(id, routine)),
  };
}

function MessageView({ message, assistant, onEdit }: { message: Message; assistant: ReturnType<typeof useAssistant>; onEdit: () => void }) {
  if (message.from === "owner") {
    return (
      <div className="ml-12 flex flex-col items-end gap-1">
        <p className="rounded-lg rounded-br-sm bg-action px-4 py-2 text-body text-on-action">{message.text}</p>
        {message.understood && <p className="text-xs text-text-secondary">{t("assistant.understood", { text: message.understood })}</p>}
      </div>
    );
  }
  const reply = message.reply!;
  const undoReason = replyUndoBlockReason(reply);
  const undoKey = undoBlockMessageKey(undoReason);
  const bookingOrPayment = reply.card?.kind === "change" && isBookingOrPaymentAction(reply.card.action.type);
  const failure = reply.status === "failed" && bookingOrPayment ? { requestId: message.id, reason: "assistant.status.failed" as const } : undefined;
  // A rule answer's text repeats its card (it is there to be read aloud); AI wording adds to it.
  const repeatsCard = reply.source === "rules" && !!reply.card && ANSWERS.has(reply.card.kind);
  return (
    <Bubble source={reply.source} text={repeatsCard ? undefined : reply.text}>
      {reply.card && (
        <ReplyCardView
          card={reply.card}
          status={reply.status}
          failure={failure}
          actions={cardActions(assistant, message.id, undoReason ? undefined : reply.undoId, reply.request ? onEdit : undefined)}
        />
      )}
      {undoKey && (bookingOrPayment
        ? <ActionFailure failure={{ requestId: `${message.id}/undo`, reason: undoKey }} />
        : <p className="text-sm text-text-secondary">{t(undoKey)}</p>)}
      {reply.followUps && !reply.status && <FollowUps items={reply.followUps} onPick={assistant.send} />}
    </Bubble>
  );
}

/** Cards that already say in words and numbers what the reply text says. */
const ANSWERS = new Set(["insight", "revenue", "customers", "stock"]);

function Bubble({ source, text, children }: { source: "rules" | "ai"; text?: string; children?: ReactNode }) {
  return (
    <div className="mr-4 space-y-3 rounded-lg rounded-bl-sm bg-surface p-4 ring-1 ring-hairline">
      {text && <p className="text-body leading-snug">{text}</p>}
      {children}
      {/* Wording by a model is said in plain words; the numbers and proposals always come from the data. */}
      {source === "ai" && <p className="text-xs text-text-secondary">{t("assistant.source.ai")}</p>}
    </div>
  );
}

function FollowUps({ items, onPick }: { items: string[]; onPick: (text: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((item) => (
        <Button key={item} variant="secondary" size="sm" align="start" onClick={() => onPick(item)}>
          {item}
        </Button>
      ))}
    </div>
  );
}
