
import type { Metadata } from "next";

import { connectDB } from "@/lib/db";
import Service from "@/models/Service";
import SiteSettings from "@/models/SiteSettings";

import ServicesListingPage from "@/components/services/listing/ServicesListingPage";

export const dynamic = "force-dynamic";

const SITE_URL = "https://www.mobilecarservices.com.au";

const PAGE_URL = `${SITE_URL}/services`;

const SEO_TITLE =
  "Mobile Mechanic Services Melbourne West | Mobile Car Services";

const SEO_DESCRIPTION =
  "Mobile mechanic services at your home or work in Melbourne's west: car servicing, batteries, brakes, jump starts, inspections and repairs. Upfront prices.";

const OG_IMAGE = `${SITE_URL}/images/seo/service-og.jpg`;

const DEFAULT_REGION = "Melbourne West";

/* ============================================================
   GET BUSINESS SETTINGS
============================================================ */

async function getBusinessSettings() {
  await connectDB();

  const settings = await SiteSettings.findOne()
    .select("primaryServiceRegion")
    .lean();

  return {
    primaryServiceRegion:
      typeof settings?.primaryServiceRegion === "string" &&
      settings.primaryServiceRegion.trim()
        ? settings.primaryServiceRegion.trim()
        : DEFAULT_REGION,
  };
}

/* ============================================================
   GET ACTIVE SERVICES
============================================================ */

async function getServices() {
  await connectDB();

  const services = await Service.find({
    status: "active",
  })
    .select(
      [
        "title",
        "slug",
        "shortDescription",
        "description",
        "heroImage",
        "estimatedTime",
        "emergencyService",
        "onSiteService",
        "ctaText",
        "featured",
        "displayOrder",
        "pricing",
      ].join(" "),
    )
    .sort({
      featured: -1,
      displayOrder: 1,
      title: 1,
    })
    .lean();

  return services.map((service) => ({
    id: String(service._id),

    title: service.title,

    slug: service.slug,

    shortDescription:
      service.shortDescription || "",

    description:
      service.description || "",

    heroImage: service.heroImage
      ? {
          publicId: service.heroImage.publicId,

          secureUrl: service.heroImage.secureUrl,

          width: service.heroImage.width,

          height: service.heroImage.height,

          format: service.heroImage.format,

          bytes: service.heroImage.bytes,

          resourceType: service.heroImage.resourceType,

          alt: service.heroImage.alt,
        }
      : null,

    estimatedTime: service.estimatedTime || "",

    pricing: {
      type: service.pricing?.type ?? "quote",

      amount: service.pricing?.amount ?? null,

      currency: service.pricing?.currency ?? "AUD",
    },

    emergencyService: Boolean(service.emergencyService),

    onSiteService: Boolean(service.onSiteService),

    ctaText: service.ctaText || "",

    featured: Boolean(service.featured),

    displayOrder: service.displayOrder ?? 0,
  }));
}

/* ============================================================
   SEO METADATA
============================================================ */

export const metadata: Metadata = {
  title: {
    absolute: SEO_TITLE,
  },

  description: SEO_DESCRIPTION,

  alternates: {
    canonical: PAGE_URL,
  },

  openGraph: {
    type: "website",

    locale: "en_AU",

    url: PAGE_URL,

    siteName: "Mobile Car Services",

    title: SEO_TITLE,

    description: SEO_DESCRIPTION,

    images: [
      {
        url: OG_IMAGE,

        width: 1200,

        height: 630,

        alt: "Mobile Car Services - Replacement, Testing and Jump Starts",
      },
    ],
  },

  twitter: {
    card: "summary_large_image",

    title: SEO_TITLE,

    description: SEO_DESCRIPTION,

    images: [OG_IMAGE],
  },

  robots: {
    index: true,

    follow: true,

    googleBot: {
      index: true,

      follow: true,

      "max-image-preview": "large",

      "max-snippet": -1,

      "max-video-preview": -1,
    },
  },
};

/* ============================================================
   SERVICES STRUCTURED DATA
============================================================ */

function getServicesStructuredData(
  services: Awaited<ReturnType<typeof getServices>>,
) {
  const serviceItems = services.map((service, index) => ({
    "@type": "ListItem",

    position: index + 1,

    name: service.title,

    url: `${SITE_URL}/services/${service.slug}`,
  }));

  return {
    "@context": "https://schema.org",

    "@graph": [
      {
        "@type": "CollectionPage",

        "@id": `${PAGE_URL}#collection`,

        url: PAGE_URL,

        name: SEO_TITLE,

        description: SEO_DESCRIPTION,

        isPartOf: {
          "@id": `${SITE_URL}/#website`,
        },

        about: {
          "@id": `${SITE_URL}/#organization`,
        },

        publisher: {
          "@id": `${SITE_URL}/#organization`,
        },

        mainEntity: {
          "@id": `${PAGE_URL}#itemlist`,
        },

        breadcrumb: {
          "@id": `${PAGE_URL}#breadcrumb`,
        },

        inLanguage: "en-AU",
      },

      {
        "@type": "ItemList",

        "@id": `${PAGE_URL}#itemlist`,

        name: "Mobile Car Services",

        numberOfItems: services.length,

        itemListOrder:
          "https://schema.org/ItemListOrderAscending",

        itemListElement: serviceItems,
      },

      {
        "@type": "BreadcrumbList",

        "@id": `${PAGE_URL}#breadcrumb`,

        itemListElement: [
          {
            "@type": "ListItem",

            position: 1,

            name: "Home",

            item: SITE_URL,
          },

          {
            "@type": "ListItem",

            position: 2,

            name: "Services",

            item: PAGE_URL,
          },
        ],
      },
    ],
  };
}

/* ============================================================
   SERVICES PAGE
============================================================ */

export default async function ServicesPage() {
  const [services, business] = await Promise.all([
    getServices(),

    getBusinessSettings(),
  ]);

  const structuredData =
    getServicesStructuredData(services);

  const safeStructuredData = JSON.stringify(
    structuredData,
  ).replace(/</g, "\\u003c");

  return (
    <>
      <main className="min-h-screen overflow-x-hidden bg-[#061A2B] text-[#F8FAFC]">
        <ServicesListingPage
          services={services}
          region={business.primaryServiceRegion}
        />
      </main>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeStructuredData,
        }}
      />
    </>
  );
}
