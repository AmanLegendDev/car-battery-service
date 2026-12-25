import Navbar from "@/components/layout/navbar/Navbar";
import Footer from "@/components/layout/footer/Footer";
import FloatingCallButton from "@/components/layout/floating-call/FloatingCallButton";
import HideOnRoutes from "@/components/layout/floating-call/HideOnRoutes";

export default function SiteLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />

      <div className="flex-1">
        {children}
      </div>

      <Footer />

      <HideOnRoutes prefixes={["/book-service", "/booking"]}>
        <FloatingCallButton />
      </HideOnRoutes>
    </div>
  );
}