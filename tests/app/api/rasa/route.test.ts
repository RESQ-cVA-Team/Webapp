import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// --- hoisted mocks ---
const authMock = vi.hoisted(() => vi.fn());
const fetchRasaTrackerEventsMock = vi.hoisted(() => vi.fn());
const mapRasaTrackerEventsMock = vi.hoisted(() => vi.fn());
const publishCommittedHistoryItemsMock = vi.hoisted(() => vi.fn());
const setCommittedCursorFloorMock = vi.hoisted(() => vi.fn());
const putUserTokensMock = vi.hoisted(() => vi.fn());
const getRasaBotForRequestMock = vi.hoisted(() => vi.fn());
const fetchMock = vi.hoisted(() => vi.fn());

vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("@/lib/rasaHistory", () => ({
  fetchRasaTrackerEvents: fetchRasaTrackerEventsMock,
  mapRasaTrackerEvents: mapRasaTrackerEventsMock,
}));
vi.mock("@/lib/sseBus", () => ({
  publishCommittedHistoryItems: publishCommittedHistoryItemsMock,
  setCommittedCursorFloor: setCommittedCursorFloorMock,
}));
vi.mock("@/lib/userTokenVault", () => ({ putUserTokens: putUserTokensMock }));
vi.mock("@/lib/rasaConfig", () => ({
  getRasaBotForRequest: getRasaBotForRequestMock,
  withUserBearerHeader: (headers: HeadersInit | undefined, accessToken: string | null | undefined) => {
    const result = new Headers(headers);
    if (accessToken) result.set("Authorization", `Bearer ${accessToken}`);
    return result;
  },
}));
vi.mock("@/lib/rasaSender", () => ({
  buildRasaSenderId: (userSub: string, threadId: number | null) =>
    threadId != null ? `${userSub}:thread:${threadId}` : userSub,
}));
vi.mock("@/lib/traceId", () => ({
  readTraceId: () => null,
  withTraceIdHeaders: () => ({}),
  createTraceLogContext: (_: unknown, extra?: unknown) => extra ?? {},
  createTraceErrorResponse: (msg: string, status: number) =>
    new Response(JSON.stringify({ error: msg }), { status }),
}));

vi.stubGlobal("fetch", fetchMock);

import { POST } from "@/app/api/rasa/route";

function makeRequest(body: Record<string, unknown> = {}): NextRequest {
  return new NextRequest("http://localhost/api/rasa", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  authMock.mockReset();
  fetchRasaTrackerEventsMock.mockReset();
  mapRasaTrackerEventsMock.mockReset();
  publishCommittedHistoryItemsMock.mockReset();
  setCommittedCursorFloorMock.mockReset();
  getRasaBotForRequestMock.mockReset();
  fetchMock.mockReset();
  publishCommittedHistoryItemsMock.mockReturnValue(0);
  mapRasaTrackerEventsMock.mockReturnValue([]);
});

afterEach(() => vi.restoreAllMocks());

describe("POST /api/rasa", () => {
  it("returns 401 when no session", async () => {
    authMock.mockResolvedValue(null);
    const res = await POST(makeRequest({ message: "hello", threadId: 1 }));
    expect(res.status).toBe(401);
  });

  it("returns 401 when session has no accessToken", async () => {
    authMock.mockResolvedValue({ user: { id: "u1" } });
    const res = await POST(makeRequest({ message: "hello", threadId: 1 }));
    expect(res.status).toBe(401);
  });

  it("returns 500 when Rasa URL is not configured", async () => {
    authMock.mockResolvedValue({ accessToken: "tok", user: { id: "u1" } });
    getRasaBotForRequestMock.mockReturnValue(null);
    const res = await POST(makeRequest({ message: "hello", threadId: 1 }));
    expect(res.status).toBe(500);
  });

  it("returns 502 when baseline tracker fetch fails", async () => {
    authMock.mockResolvedValue({ accessToken: "tok", user: { id: "u1" } });
    getRasaBotForRequestMock.mockReturnValue({ lang: "cs-cz", url: "http://rasa:5005", label: "Čeština" });
    fetchRasaTrackerEventsMock.mockResolvedValue({ events: [], error: "Rasa down", status: 503 });

    const res = await POST(makeRequest({ message: "hello", threadId: 1 }));
    expect(res.status).toBe(502);
  });

  it("returns ok with publishedMessages on success", async () => {
    authMock.mockResolvedValue({ accessToken: "tok", user: { id: "u1" }, accessTokenExpires: 9999999 });
    getRasaBotForRequestMock.mockReturnValue({ lang: "cs-cz", url: "http://rasa:5005", label: "Čeština" });

    // baseline tracker
    fetchRasaTrackerEventsMock
      .mockResolvedValueOnce({ events: [{ event: "session_started" }], error: undefined, status: 200 })
      // committed tracker after response
      .mockResolvedValueOnce({ events: [{ event: "session_started" }, { event: "user", text: "hello" }, { event: "bot", text: "hi" }], error: undefined, status: 200 });

    mapRasaTrackerEventsMock.mockReturnValue([
      { role: "user", text: "hello", debug: { eventIndex: 1, turnIndex: 1 } },
      { role: "assistant", text: "hi", feedbackKey: "bot:2", debug: { eventIndex: 2, turnIndex: 1 } },
    ]);
    publishCommittedHistoryItemsMock.mockReturnValue(2);

    // Mock Rasa upstream returning a streamable response
    const bodyStream = new ReadableStream({ start(c) { c.close(); } });
    fetchMock.mockResolvedValue({ ok: true, status: 200, body: bodyStream });

    const res = await POST(makeRequest({ message: "hello", threadId: 1 }));
    expect(res.status).toBe(200);

    // The session's token comes from the token store; writing it back could
    // only replace the stored expiry with the session cookie's.
    expect(putUserTokensMock).not.toHaveBeenCalled();

    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(typeof body.publishedMessages).toBe("number");
  });

  it("forwards caller metadata and accepts metadata.ui_display_text", async () => {
    authMock.mockResolvedValue({ accessToken: "tok", user: { id: "u1" }, accessTokenExpires: 9999999 });
    getRasaBotForRequestMock.mockReturnValue({ lang: "cs-cz", url: "http://rasa:5005", label: "Čeština" });

    fetchRasaTrackerEventsMock
      .mockResolvedValueOnce({ events: [], error: undefined, status: 200 })
      .mockResolvedValueOnce({ events: [], error: undefined, status: 200 });

    mapRasaTrackerEventsMock.mockReturnValue([]);
    publishCommittedHistoryItemsMock.mockReturnValue(0);

    const bodyStream = new ReadableStream({ start(c) { c.close(); } });
    fetchMock.mockResolvedValue({ ok: true, status: 200, body: bodyStream });

    const res = await POST(makeRequest({
      message: "hi",
      threadId: 1,
      metadata: {
        source: "thread-bootstrap",
        bootstrap: true,
        ui_display_text: "Start thread",
      },
    }));

    expect(res.status).toBe(200);
    const call = fetchMock.mock.calls[0];
    expect(call?.[0]).toBe("http://rasa:5005/webhooks/rest/webhook?stream=true");
    const init = call?.[1] as { body?: string; method?: string; headers?: Headers };
    expect(init.method).toBe("POST");
    expect(init.headers?.get("Content-Type")).toBe("application/json");
    // The user's Keycloak token is the only credential, sent as a Bearer header.
    expect(init.headers?.get("Authorization")).toBe("Bearer tok");

    const upstreamBody = JSON.parse(init.body || "{}");
    expect(upstreamBody.sender).toBe("u1:thread:1");
    expect(upstreamBody.message).toBe("hi");
    expect(upstreamBody.metadata).toEqual(
      expect.objectContaining({
        source: "thread-bootstrap",
        bootstrap: true,
        ui_display_text: "Start thread",
      })
    );
  });

  it("tells Action the language of the bot that hears the message", async () => {
    authMock.mockResolvedValue({ accessToken: "tok", user: { id: "u1" }, accessTokenExpires: 9999999 });
    getRasaBotForRequestMock.mockReturnValue({ lang: "cs-cz", url: "http://rasa:5005", label: "Čeština" });
    fetchRasaTrackerEventsMock.mockResolvedValue({ events: [], error: undefined, status: 200 });
    fetchMock.mockResolvedValue({ ok: true, status: 200, body: new ReadableStream({ start(c) { c.close(); } }) });

    await POST(makeRequest({ message: "Ukaž DTN", threadId: 1, metadata: { language: "en" } }));

    const init = fetchMock.mock.calls[0]?.[1] as { body?: string };
    expect(JSON.parse(init.body || "{}").metadata.language).toBe("cs-cz");
  });

  it("seeds the cursor floor from the baseline tracker event count", async () => {
    authMock.mockResolvedValue({ accessToken: "tok", user: { id: "u1" } });
    getRasaBotForRequestMock.mockReturnValue({ lang: "cs-cz", url: "http://rasa:5005", label: "Čeština" });

    const baselineEvents = [{ event: "session_started" }, { event: "user", text: "prev" }];
    fetchRasaTrackerEventsMock
      .mockResolvedValueOnce({ events: baselineEvents, error: undefined, status: 200 })
      .mockResolvedValueOnce({ events: baselineEvents, error: undefined, status: 200 });

    mapRasaTrackerEventsMock.mockReturnValue([]);
    publishCommittedHistoryItemsMock.mockReturnValue(0);

    const bodyStream = new ReadableStream({ start(c) { c.close(); } });
    fetchMock.mockResolvedValue({ ok: true, status: 200, body: bodyStream });

    await POST(makeRequest({ message: "hi", threadId: 1 }));

    // baseline has 2 events → cursor floor should be set to index 1 (length - 1)
    expect(setCommittedCursorFloorMock).toHaveBeenCalledWith(
      expect.any(String),
      baselineEvents.length - 1
    );
  });

  it("reads the tracker (baseline and committed) with the user's own token", async () => {
    authMock.mockResolvedValue({ accessToken: "tok", user: { id: "u1" } });
    getRasaBotForRequestMock.mockReturnValue({ lang: "cs-cz", url: "http://rasa:5005", label: "Čeština" });
    fetchRasaTrackerEventsMock.mockResolvedValue({ events: [], error: undefined, status: 200 });
    mapRasaTrackerEventsMock.mockReturnValue([]);
    publishCommittedHistoryItemsMock.mockReturnValue(0);
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      body: new ReadableStream({ start(c) { c.close(); } }),
    });

    await POST(makeRequest({ message: "hi", threadId: 1 }));

    expect(fetchRasaTrackerEventsMock).toHaveBeenCalledTimes(2);
    for (const call of fetchRasaTrackerEventsMock.mock.calls) {
      expect(call).toEqual(["http://rasa:5005", "u1:thread:1", "tok"]);
    }
  });
});
