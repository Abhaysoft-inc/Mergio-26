"use client";

import Form from "next/form";
import { useRef } from "react";

// Search and tech-stack filter for /projects. A plain GET form (works without JavaScript); with
// JavaScript it updates the results as you type or pick, without a full page load.
export function ProjectFilters({
  q,
  tag,
  tags,
}: {
  q: string;
  tag: string | null;
  tags: string[];
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const submit = (delay: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => formRef.current?.requestSubmit(), delay);
  };

  return (
    <Form
      ref={formRef}
      action="/projects"
      replace
      scroll={false}
      role="search"
      className="panel mt-8 flex flex-wrap items-end gap-3 p-4 sm:p-5"
    >
      <label className="field min-w-[min(100%,16rem)] flex-[2_1_16rem]">
        <span className="mb-1.5 text-sm text-(color:--muted)">Search</span>
        <span className="relative block">
          <svg
            aria-hidden="true"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-(color:--dim)"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="search"
            name="q"
            defaultValue={q}
            placeholder="Project name or what it does"
            autoComplete="off"
            className="pl-10!"
            onChange={() => submit(350)}
          />
        </span>
      </label>
      <label className="field min-w-[min(100%,12rem)] flex-[1_1_12rem]">
        <span className="mb-1.5 text-sm text-(color:--muted)">Tech stack</span>
        <select name="tag" defaultValue={tag ?? ""} onChange={() => submit(0)}>
          <option value="">Any technology</option>
          {tags.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {/* Without JavaScript nothing submits on change, so keep a button for that case. */}
      <noscript>
        <button className="btn btn-ghost min-h-11" type="submit">
          Search
        </button>
      </noscript>
      {(q || tag) && (
        <button
          type="button"
          className="btn btn-ghost min-h-11 text-sm"
          onClick={() => {
            const form = formRef.current;
            if (!form) return;
            for (const field of form.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select")) {
              field.value = "";
            }
            submit(0);
          }}
        >
          Clear
        </button>
      )}
    </Form>
  );
}
