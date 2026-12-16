import { auth } from "@/auth";
import { uploadToBunnyStorage } from "@/lib/bunny-storage";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

const MAX_REQUEST_BYTES = 4 * 1024 * 1024 + 64 * 1024;

export async function POST(request: Request) {
  try {
    const session = await auth();

    if (!session?.user || session.user.role !== "admin") {
      return NextResponse.json(
        { success: false, message: "You are not authorised to upload files." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > MAX_REQUEST_BYTES) {
      return NextResponse.json(
        { success: false, message: "Upload request is too large. Maximum file size is 4 MB." },
        { status: 413, headers: { "Cache-Control": "no-store" } }
      );
    }

    const formData = await request.formData();
    const file = formData.get("file");
    const folder = formData.get("folder");

    if (!(file instanceof File) || typeof folder !== "string") {
      return NextResponse.json(
        { success: false, message: "A file and upload folder are required." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const uploaded = await uploadToBunnyStorage(file, "admin", folder);

    return NextResponse.json(
      { success: true, ...uploaded, width: 0, height: 0 },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unable to upload this image.";
    const status =
      message.includes("4 MB") || message.includes("Invalid") || message.includes("Allowed")
        ? 400
        : 500;

    console.error("Admin Bunny upload error:", error);
    return NextResponse.json(
      { success: false, message },
      { status, headers: { "Cache-Control": "no-store" } }
    );
  }
}
