'use client';

import { unstable_rethrow } from 'next/navigation';
import { useTransition } from 'react';

interface ServerActionOptions<Answer> {
  readonly action: (form: FormData) => Promise<Answer>;
  /** What to say when the connection is lost: nobody knows whether the change was made. */
  readonly noAnswer: Answer;
  readonly onAnswer: (answer: Answer) => void;
}

/** Sends a form that keeps what the person wrote, and always ends with an answer. */
export function useServerAction<Answer>({
  action,
  noAnswer,
  onAnswer,
}: ServerActionOptions<Answer>): {
  readonly pending: boolean;
  readonly send: (form: FormData) => void;
} {
  const [pending, startTransition] = useTransition();

  function send(form: FormData): void {
    startTransition(async () => {
      let answer: Answer;
      try {
        answer = await action(form);
      } catch (error: unknown) {
        // When the session ended, Next.js uses this error to open the sign-in page.
        unstable_rethrow(error);
        answer = noAnswer;
      }
      onAnswer(answer);
    });
  }

  return { pending, send };
}
