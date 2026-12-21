/* =========================================
   LINK HELPERS FOR RICH TEXT CONTENT
   - Keeps tel: and mailto: links clickable
   - Opens only external links in a new tab
   - Turns plain Australian mobile numbers
     into tap-to-call links
========================================= */

const AU_MOBILE_PATTERN =
  /(\+61\s?4\d{2}\s?\d{3}\s?\d{3}|\b04\d{2}\s?\d{3}\s?\d{3}\b)/g;

export function toTelHref(phone: string) {
  const digits = phone.replace(/[^\d+]/g, "");

  if (digits.startsWith("+61")) {
    return `tel:${digits}`;
  }

  if (digits.startsWith("0")) {
    return `tel:+61${digits.slice(1)}`;
  }

  return `tel:${digits}`;
}

export function isExternalHref(href: string) {
  return /^https?:\/\//i.test(href) &&
    !/^https?:\/\/(www\.)?mobilecarservices\.com\.au(\/|$)/i.test(href);
}

/**
 * Builds the attributes for an <a> tag:
 * - empty href with a phone number as text is fixed later by linkifyPhoneNumbers
 * - tel:, mailto: and internal links stay in the same tab
 * - external links open in a new tab with safe rel values
 */
export function buildAnchorAttribs(
  attribs: Record<string, string>
): Record<string, string> {
  const href = (attribs.href || "").trim();
  const next: Record<string, string> = { ...attribs, href };

  if (isExternalHref(href)) {
    next.target = "_blank";
    next.rel = "noopener noreferrer";
  } else {
    delete next.target;
    delete next.rel;
  }

  return next;
}

/**
 * Makes phone numbers in sanitized HTML tappable.
 * 1. <a> tags with an empty or missing href whose text is a phone number get a tel: href.
 * 2. Plain phone numbers in text (outside any <a>) are wrapped in a tel: link.
 */
export function linkifyPhoneNumbers(html: string) {
  if (!html) return html;

  // 1. Repair anchors that lost their href but contain a phone number.
  let output = html.replace(
    /<a\b([^>]*)>(\s*(?:\+61\s?4\d{2}\s?\d{3}\s?\d{3}|04\d{2}\s?\d{3}\s?\d{3})\s*)<\/a>/gi,
    (match, attrs: string, text: string) => {
      const hrefMatch = attrs.match(/\bhref\s*=\s*"([^"]*)"/i);
      const href = hrefMatch ? hrefMatch[1].trim() : "";

      if (href && href !== "#") {
        return match;
      }

      const cleanAttrs = attrs
        .replace(/\s*\bhref\s*=\s*"[^"]*"/i, "")
        .replace(/\s*\btarget\s*=\s*"[^"]*"/i, "")
        .replace(/\s*\brel\s*=\s*"[^"]*"/i, "");

      return `<a${cleanAttrs} href="${toTelHref(text)}">${text}</a>`;
    }
  );

  // 2. Wrap plain phone numbers that sit outside anchors and tags.
  const parts = output.split(/(<a\b[\s\S]*?<\/a>|<[^>]+>)/gi);

  output = parts
    .map((part) => {
      if (!part || part.startsWith("<")) {
        return part;
      }

      return part.replace(
        AU_MOBILE_PATTERN,
        (phone) => `<a href="${toTelHref(phone)}">${phone}</a>`
      );
    })
    .join("");

  return output;
}
