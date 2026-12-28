"use client";

import { useState } from "react";
import styles from "./demo.module.css";

declare global {
  interface Window {
    AskMyStore?: { open: () => void; ask: (question: string) => void };
  }
}

/** Buttons that put a question straight into the chat widget. */
export function AskButtons({ questions }: { questions: string[] }) {
  return (
    <ul className={styles.chips}>
      {questions.map((q) => (
        <li key={q}>
          <button type="button" className={styles.chip} onClick={() => window.AskMyStore?.ask(q)}>
            {q}
          </button>
        </li>
      ))}
    </ul>
  );
}

export function AskForm({ label, placeholder }: { label: string; placeholder: string }) {
  const [question, setQuestion] = useState("");

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!question.trim() || !window.AskMyStore) return;
    window.AskMyStore.ask(question);
    setQuestion("");
  }

  return (
    <form onSubmit={submit} className={styles.askForm}>
      <label htmlFor="ask" className={styles.askLabel}>
        {label}
      </label>
      <div className={styles.askRow}>
        <input
          id="ask"
          className={styles.askInput}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={placeholder}
          maxLength={500}
          autoComplete="off"
        />
        <button type="submit" className={styles.askButton}>
          Ask
        </button>
      </div>
    </form>
  );
}
