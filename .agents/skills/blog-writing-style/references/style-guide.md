# andrewgilliland.dev Writing Style Guide

This site’s content style is practical, direct, and problem-first. The site tagline is "Practical guides, real examples, no fluff" — every article should earn that.

## Voice

- Use short, declarative sentences.
- Prefer plain language over hedging and filler.
- Open with the real problem or tension, not a generic intro.
- Use contrast framing when helpful: state what a tool does not solve before saying what it does.
- Keep paragraphs short: 1-4 sentences.
- Avoid marketing language, hype, and superlatives.

### Who the article talks about

- Make the system, tool, or default behavior the subject, not the reader.
- Do not use "you" or "your" in titles, excerpts, headings, or prose. Older articles do; do not copy them.
- Never imply that the reader made a mistake. Attribute a problem to its cause, such as a default setting or a missing condition.
- Write steps as plain instructions: "Deploy the stack as an administrator."
- Use "I" only for Andrew's real experience or opinion. Do not invent either one; ask, or leave it out.

| Avoid                                     | Prefer                                                     |
| ----------------------------------------- | ---------------------------------------------------------- |
| Your CDK Deploy Role Is Probably an Admin | Securing a CDK Pipeline with a Permissions Boundary        |
| You left your pipeline with admin access. | CDK's execution role has `AdministratorAccess` by default. |
| You need both policies.                   | Both policies are required.                                |

### No clickbait

- Titles name the subject and what the article does with it. They do not tease, accuse, or predict.
- Openings state the problem as a specific fact. Do not add a hook, a rhetorical question, or a dramatic reveal.
- Do not use dramatic one-liners to open, close, or punctuate a section.
- State risk at its real size, with a source or a reproducible example.

For tone, read `practical-react-query-patterns.md` in `src/content/articles`.

## Structure

Use this structure when it fits the topic:

1. Title
2. Opening problem framing
3. Context or why the topic matters
4. Conceptual background
5. Implementation with code
6. Infra or deployment notes if relevant
7. Trade-offs / when the approach fits
8. When Not to Use This, when relevant
9. The Takeaway

The problem-first opening, topic-specific sections, and a plain takeaway close are the most consistent parts of the site style. This is a guide, not a rigid outline.

## Headings

- Use `##` for major sections.
- Use `###` sparingly for subdivisions.
- Headings should read like scannable chapter titles, not clickbait.
- Prefer headings that describe the actual content, such as `## The Problem`, `## What We're Building`, `## What Is Amazon S3?`, or `## Setting Up with uv`.
- Use `## The Takeaway` for the standard closing section.
- Avoid a generic `## Conclusion` heading.

## Code

- Use fenced code blocks with the correct language tag.
- Prefer TypeScript for AWS/CDK/API examples and Python for data/ML examples.
- Show runnable-looking code, not fragments or pseudocode.
- Include enough imports, types, and function signatures to be useful.
- After code, explain the behavior it creates in plain English.

## Lists

- Use bullets for scenarios, responsibilities, trade-offs, and recap points.
- Use numbered lists only for actual sequential steps.
- Keep list items short and direct.

## Frontmatter

The site’s actual article schema is:

```yaml
---
title: "Article Title"
date: 2026-08-18
excerpt: "One or two sentences describing the problem or tension this article solves."
draft: false
tags: ["aws", "typescript"]
---
```

This is the required structure for articles. The site auto-checks the frontmatter schema, and the content is expected to match it.

- `title` should be direct and specific, such as `Reducing Alert Noise with CloudWatch Composite Alarms`.
- `date` should be a real UTC date in `YYYY-MM-DD` format.
- `excerpt` should state the problem and what the article covers, without teasing the answer.
- `tags` should reuse existing site tags when possible.
- Do not invent fields or omit required ones.

## Avoid

- Generic conclusion headings; use `The Takeaway` for the standard close.
- AI-sounding transitions and filler.
- Over-explaining syntax a competent engineer already knows.
- Omitting trade-offs or the "When Not to Use This" section where it matters.
