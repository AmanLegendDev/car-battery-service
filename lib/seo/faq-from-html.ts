/* ============================================================
   FAQ EXTRACTION FROM RICH TEXT
   Builds FAQPage structured data from the visible
   "Frequently asked questions" section of CMS content,
   so the markup always matches what users see.
============================================================ */

export interface FaqItem {
  question: string;
  answer: string;
}

function stripHtml(value: string) {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Finds the first <h2> whose text mentions "frequently asked" or "FAQ",
 * then reads each <h3> question and the content that follows it
 * until the next heading.
 */
export function extractFaqsFromHtml(
  html: string | null | undefined,
  limit = 10,
): FaqItem[] {
  if (!html) return [];

  const sectionStart = html.search(
    /<h2\b[^>]*>(?:(?!<\/h2>)[\s\S])*(frequently asked|faq)(?:(?!<\/h2>)[\s\S])*<\/h2>/i,
  );

  if (sectionStart === -1) return [];

  const afterHeading = html.slice(sectionStart).replace(/^<h2\b[\s\S]*?<\/h2>/i, "");

  const nextH2 = afterHeading.search(/<h2\b/i);

  const section = nextH2 === -1 ? afterHeading : afterHeading.slice(0, nextH2);

  const items: FaqItem[] = [];

  const pattern = /<h3\b[^>]*>([\s\S]*?)<\/h3>([\s\S]*?)(?=<h3\b|$)/gi;

  let match: RegExpExecArray | null;

  while ((match = pattern.exec(section)) && items.length < limit) {
    const question = stripHtml(match[1]);
    const answer = stripHtml(match[2]);

    if (question.length > 5 && answer.length > 20) {
      items.push({ question, answer });
    }
  }

  return items;
}

export function getFaqPageSchema(
  pageUrl: string,
  faqs: FaqItem[],
) {
  if (faqs.length === 0) return null;

  return {
    "@type": "FAQPage",

    "@id": `${pageUrl}#faq`,

    url: pageUrl,

    mainEntity: faqs.map((faq) => ({
      "@type": "Question",

      name: faq.question,

      acceptedAnswer: {
        "@type": "Answer",

        text: faq.answer,
      },
    })),
  };
}
