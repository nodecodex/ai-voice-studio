import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";

const DEFAULT_INSTALLER_PATH =
  "C:\\cargo-target\\ai-voice-studio\\release\\bundle\\nsis\\AI-Voice-Studio_0.2.0_x64-setup.exe";
const DOWNLOAD_FILENAME = "AI-Voice-Studio_0.2.0_x64-setup.exe";

function resolveInstallerPath(): string {
  return process.env.DESKTOP_INSTALLER_PATH || DEFAULT_INSTALLER_PATH;
}

export async function HEAD() {
  const filePath = resolveInstallerPath();
  try {
    const info = await stat(/*turbopackIgnore: true*/ filePath);
    if (!info.isFile()) {
      return new NextResponse(null, { status: 404 });
    }
    return new NextResponse(null, {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="${DOWNLOAD_FILENAME}"`,
        "Content-Length": String(info.size),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return new NextResponse(null, { status: 404 });
  }
}

export async function GET() {
  const filePath = resolveInstallerPath();
  try {
    const info = await stat(/*turbopackIgnore: true*/ filePath);
    if (!info.isFile()) {
      return NextResponse.json(
        { detail: "Windows installer file is not available. Run build-desktop-release.bat first." },
        { status: 404 }
      );
    }
    const stream = createReadStream(/*turbopackIgnore: true*/ filePath);
    const webStream = Readable.toWeb(stream) as ReadableStream<Uint8Array>;
    return new NextResponse(webStream, {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="${DOWNLOAD_FILENAME}"`,
        "Content-Length": String(info.size),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json(
      { detail: "Windows installer not found on disk. Run build-desktop-release.bat to generate it." },
      { status: 404 }
    );
  }
}
