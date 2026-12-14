import { NextResponse } from "next/server";
import { guardApi } from "@/lib/auth/guard";
import { listAvailableRequests } from "@/lib/waste-manager/available-requests";

export async function GET(request: Request) {
  const guard = await guardApi("WASTE_MANAGER");
  if (!guard.ok) return guard.response;
  const raw = Number(new URL(request.url).searchParams.get("page") ?? "1");
  const page = Number.isInteger(raw) && raw >= 1 ? raw : 1;
  try {
    return NextResponse.json(await listAvailableRequests(page));
  } catch {
    return NextResponse.json({ error: "Failed to load available requests" }, { status: 500 });
  }
}
