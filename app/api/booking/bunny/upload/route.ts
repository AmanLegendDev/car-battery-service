import { uploadToBunnyStorage } from "@/lib/bunny-storage";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

const MAX_REQUEST_BYTES = 4 * 1024 * 1024 + 64 * 1024;

function isSameOriginRequest(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");

  if (!origin || !host) return false;

  try {
    return new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  try {
    if (!isSameOriginRequest(request)) {
      return NextResponse.json(
        { success: false, message: "Invalid upload origin." },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }

    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > MAX_REQUEST_BYTES) {
      return NextResponse.json(
        { success: false, message: "Each photo or video must be 4 MB or smaller." },
        { status: 413, headers: { "Cache-Control": "no-store" } }
      );
    }

    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { success: false, message: "Please select a file to upload." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const uploaded = await uploadToBunnyStorage(file, "booking");

    return NextResponse.json(
      { success: true, ...uploaded },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unable to upload this file.";
    const status =
      message.includes("4 MB") || message.includes("Allowed") || message.includes("valid")
        ? 400
        : 500;

    console.error("Booking Bunny upload error:", error);
    return NextResponse.json(
      { success: false, message },
      { status, headers: { "Cache-Control": "no-store" } }
    );
  }
}
