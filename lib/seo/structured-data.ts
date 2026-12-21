
const SITE_URL = "https://www.mobilecarservices.com.au";

const BUSINESS_NAME = "Mobile Car Services";

const BUSINESS_DESCRIPTION =
  "Mobile Car Services is a mobile mechanic for Melbourne's western suburbs and the Geelong side. We come to your home, workplace or roadside for car servicing, battery replacement and testing, jump starts, brakes, pre-purchase inspections, alternator and starter motor repairs, with the price confirmed before work starts.";

/* Cities and suburbs served (kept in sync with published service areas). */
export const AREAS_SERVED = [
  "Werribee",
  "Hoppers Crossing",
  "Tarneit",
  "Truganina",
  "Point Cook",
  "Williams Landing",
  "Wyndham Vale",
  "Manor Lakes",
  "Mambourin",
  "Werribee South",
  "Laverton",
  "Altona",
  "Altona Meadows",
  "Williamstown",
  "Footscray",
  "Caroline Springs",
  "Melton",
  "Rockbank",
  "Aintree",
  "Eynesbury",
  "Weir Views",
  "Seabrook",
  "Little River",
  "Lara",
  "Corio",
  "Geelong",
] as const;

export function getAreaServedSchema() {
  return AREAS_SERVED.map((name) => ({
    "@type": "City",
    name: `${name} VIC`,
  }));
}

const PHONE = "+61 467 037 886";

const LOGO_URL = `${SITE_URL}/images/logo/logo.png`;

/* ============================================================
   AUTOMOTIVE BUSINESS SCHEMA
============================================================ */

export function getOrganizationSchema() {
  return {
    "@type": "AutoRepair",

    "@id": `${SITE_URL}/#organization`,

    name: BUSINESS_NAME,

    url: SITE_URL,

    description: BUSINESS_DESCRIPTION,

    telephone: PHONE,

    contactPoint: {
      "@id": `${SITE_URL}/#contact-point`,
    },

    logo: {
      "@type": "ImageObject",

      "@id": `${SITE_URL}/#logo`,

      url: LOGO_URL,

      contentUrl: LOGO_URL,

      width: 1254,

      height: 1254,

      caption: BUSINESS_NAME,
    },

    image: {
      "@id": `${SITE_URL}/#logo`,
    },

    areaServed: getAreaServedSchema(),

    priceRange: "$$",

    currenciesAccepted: "AUD",

    paymentAccepted: "Credit Card, Debit Card, Afterpay, Zip Pay, PayPal, Apple Pay, Google Pay",

    openingHoursSpecification: [
      {
        "@type": "OpeningHoursSpecification",

        dayOfWeek: [
          "Monday",
          "Tuesday",
          "Wednesday",
          "Thursday",
          "Friday",
          "Saturday",
          "Sunday",
        ],

        opens: "07:00",

        closes: "21:00",
      },
    ],

    knowsAbout: [
      "Mobile mechanic services",
      "Mobile car servicing and logbook servicing",
      "Car battery replacement and testing",
      "Jump start assistance",
      "Brake pad and rotor replacement",
      "Pre-purchase car inspections",
      "Alternator and starter motor replacement",
      "Engine and electrical diagnostics",
    ],

    slogan: "We come to you across Melbourne's west",
  };
}

/* ============================================================
   CONTACT POINT SCHEMA
============================================================ */

export function getContactPointSchema() {
  return {
    "@type": "ContactPoint",

    "@id": `${SITE_URL}/#contact-point`,

    telephone: PHONE,

    contactType: "customer service",

    areaServed: {
      "@type": "Place",

      name: "Melbourne West",
    },

    availableLanguage: ["English"],
  };
}

/* ============================================================
   WEBSITE SCHEMA
============================================================ */

export function getWebsiteSchema() {
  return {
    "@type": "WebSite",

    "@id": `${SITE_URL}/#website`,

    url: SITE_URL,

    name: BUSINESS_NAME,

    description: BUSINESS_DESCRIPTION,

    publisher: {
      "@id": `${SITE_URL}/#organization`,
    },

    inLanguage: "en-AU",
  };
}

/* ============================================================
   GLOBAL STRUCTURED DATA
============================================================ */

export function getGlobalStructuredData() {
  return {
    "@context": "https://schema.org",

    "@graph": [
      getOrganizationSchema(),

      getContactPointSchema(),

      getWebsiteSchema(),
    ],
  };
}
