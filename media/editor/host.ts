import {
    ConfirmResult,
    DelayPromptResult,
    errorMessage,
    MessageType
} from "../../shared/messaging";
import { messageHandler } from "./state";

export const changedMessage = "The DMI changed in the meantime. Try again.";

export const notify = {
    error: (text: string) => messageHandler.sendEvent({ type: MessageType.Alert, text }),
    warn: (text: string) => messageHandler.sendEvent({ type: MessageType.Warning, text }),
    info: (text: string) => messageHandler.sendEvent({ type: MessageType.Info, text }),
    failure: (error: unknown) => notify.error(errorMessage(error))
};

export async function confirmStateChange(
    action: "rename" | "delete",
    names: string[],
    dreamLens: boolean
) {
    const named = [...new Set(names.filter(Boolean))];
    if (!dreamLens || !named.length) return true;
    const reply = await messageHandler.sendRequest<ConfirmResult>({
        type: MessageType.ConfirmStateChange,
        action,
        names: named
    });
    return reply.proceed;
}

export function findUsages(state?: string) {
    messageHandler.sendEvent({ type: MessageType.FindUsagesRequest, state });
}

export async function askDelay(value: string, count: number) {
    const reply = await messageHandler.sendRequest<DelayPromptResult>({
        type: MessageType.DelayPrompt,
        value,
        count
    });
    return reply.delay;
}
