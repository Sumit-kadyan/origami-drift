import type { PaperThemeId } from './OrigamiCanvas';

export type P2PConnectionStatus =
  | 'idle'
  | 'gathering-offer'
  | 'waiting-answer'
  | 'gathering-answer'
  | 'waiting-connect'
  | 'connected'
  | 'disconnected'
  | 'error';

export type P2PRole = 'none' | 'host' | 'guest';

export interface RemotePeerState {
  connected: boolean;
  name: string;
  theme: PaperThemeId;
  x: number;
  y: number;
  z: number;
  pitch: number;
  yaw: number;
  roll: number;
  airspeed: number;
  score: number;
  boostActive: boolean;
  lastUpdateMs: number;
  hasPose: boolean;
}

export interface LocalFlightPacket {
  x: number;
  y: number;
  z: number;
  pitch: number;
  yaw: number;
  roll: number;
  airspeed: number;
  score: number;
  boostActive: boolean;
  theme: PaperThemeId;
}

interface CompactSignalPayload {
  v: 1;
  t: 'o' | 'a';
  s: string;
  n: string;
  th: PaperThemeId;
}

export interface P2PSnapshot {
  status: P2PConnectionStatus;
  role: P2PRole;
  localCode: string;
  partnerName: string;
  errorMessage: string;
  iceCount: number;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ],
  iceCandidatePoolSize: 2,
};

const OFFER_PREFIX = 'OD1-';
const ANSWER_PREFIX = 'OD2-';

function sanitizeCallsign(raw: string): string {
  const cleaned = raw.replace(/[^\w\s-]/g, '').trim().slice(0, 16);
  return cleaned || 'Sky Pilot';
}

function isPaperTheme(val: unknown): val is PaperThemeId {
  return val === 'cream' || val === 'coral' || val === 'gold';
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64: string): Uint8Array {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function compressString(text: string): Promise<Uint8Array> {
  const raw = new TextEncoder().encode(text);
  if (typeof CompressionStream === 'undefined') {
    const out = new Uint8Array(raw.length + 1);
    out[0] = 0; // uncompressed marker
    out.set(raw, 1);
    return out;
  }
  const cs = new CompressionStream('deflate-raw');
  const writer = cs.writable.getWriter();
  writer.write(raw);
  writer.close();
  const compressed = new Uint8Array(await new Response(cs.readable).arrayBuffer());
  const out = new Uint8Array(compressed.length + 1);
  out[0] = 1; // deflate-raw marker
  out.set(compressed, 1);
  return out;
}

async function decompressString(bytes: Uint8Array): Promise<string> {
  if (bytes.length < 2) {
    throw new Error('Code is too short.');
  }
  const mode = bytes[0];
  const body = bytes.slice(1);
  if (mode === 0) {
    return new TextDecoder().decode(body);
  }
  if (mode !== 1 || typeof DecompressionStream === 'undefined') {
    throw new Error('Unsupported code format in this browser.');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(body);
  writer.close();
  const raw = new Uint8Array(await new Response(ds.readable).arrayBuffer());
  return new TextDecoder().decode(raw);
}

/**
 * Strips non-essential SDP attributes while keeping ICE credentials, DTLS fingerprint,
 * SCTP data channel lines, and gathered candidates intact for compact WhatsApp-friendly IDs.
 */
function compactSdp(sdp: string): string {
  const lines = sdp.split(/\r?\n/);
  const kept: string[] = [];
  for (const line of lines) {
    if (!line) continue;
    if (
      line.startsWith('v=') ||
      line.startsWith('o=') ||
      line.startsWith('s=') ||
      line.startsWith('t=') ||
      line.startsWith('a=group:') ||
      line.startsWith('a=msid-semantic:') ||
      line.startsWith('m=application') ||
      line.startsWith('c=') ||
      line.startsWith('a=ice-ufrag:') ||
      line.startsWith('a=ice-pwd:') ||
      line.startsWith('a=ice-options:') ||
      line.startsWith('a=fingerprint:') ||
      line.startsWith('a=setup:') ||
      line.startsWith('a=mid:') ||
      line.startsWith('a=sctp-port:') ||
      line.startsWith('a=max-message-size:') ||
      line.startsWith('a=candidate:') ||
      line.startsWith('a=end-of-candidates')
    ) {
      kept.push(line);
    }
  }
  return kept.join('\r\n') + '\r\n';
}

export function extractSignalCodeFromText(rawInput: string): string {
  const trimmed = rawInput.trim();
  const match = trimmed.match(/OD[12]-[A-Za-z0-9_-]+/);
  if (match) return match[0];
  return trimmed.replace(/\s+/g, '');
}

export function detectCodeKind(rawInput: string): 'offer' | 'answer' | 'unknown' {
  const code = extractSignalCodeFromText(rawInput);
  if (code.startsWith(OFFER_PREFIX)) return 'offer';
  if (code.startsWith(ANSWER_PREFIX)) return 'answer';
  return 'unknown';
}

async function encodeSignalCode(payload: CompactSignalPayload): Promise<string> {
  const json = JSON.stringify(payload);
  const packed = await compressString(json);
  const prefix = payload.t === 'o' ? OFFER_PREFIX : ANSWER_PREFIX;
  return prefix + bytesToBase64Url(packed);
}

async function decodeSignalCode(rawInput: string): Promise<CompactSignalPayload> {
  const code = extractSignalCodeFromText(rawInput);
  if (!code.startsWith(OFFER_PREFIX) && !code.startsWith(ANSWER_PREFIX)) {
    throw new Error('Invalid Flight ID. It should start with OD1- (Invite) or OD2- (Reply).');
  }
  const encoded = code.slice(4);
  const bytes = base64UrlToBytes(encoded);
  const json = await decompressString(bytes);
  const parsed: unknown = JSON.parse(json);

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    (parsed as CompactSignalPayload).v !== 1 ||
    ((parsed as CompactSignalPayload).t !== 'o' && (parsed as CompactSignalPayload).t !== 'a') ||
    typeof (parsed as CompactSignalPayload).s !== 'string'
  ) {
    throw new Error('This Flight ID is incomplete or corrupted. Ask your partner to copy it again.');
  }

  const p = parsed as CompactSignalPayload;
  return {
    v: 1,
    t: p.t,
    s: p.s,
    n: sanitizeCallsign(typeof p.n === 'string' ? p.n : 'Sky Pilot'),
    th: isPaperTheme(p.th) ? p.th : 'cream',
  };
}

export function createInitialRemotePeerState(): RemotePeerState {
  return {
    connected: false,
    name: 'Partner',
    theme: 'coral',
    x: 10,
    y: 35,
    z: 97,
    pitch: -0.02,
    yaw: 0,
    roll: 0,
    airspeed: 26,
    score: 0,
    boostActive: false,
    lastUpdateMs: 0,
    hasPose: false,
  };
}

/**
 * Pure Serverless WebRTC Peer-to-Peer Multiplayer Manager.
 * Exchanges compact compressed SDP+ICE codes over external chat apps (WhatsApp, etc.)
 * and opens a direct low-latency RTCDataChannel with zero 3rd-party databases.
 */
export class OrigamiP2PManager {
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private localName = 'Sky Pilot';
  private localTheme: PaperThemeId = 'cream';
  private lastSentSeq = 0;
  private lastRecvSeq = -1;
  private snapshot: P2PSnapshot = {
    status: 'idle',
    role: 'none',
    localCode: '',
    partnerName: '',
    errorMessage: '',
    iceCount: 0,
  };
  private onSnapshot: (snap: P2PSnapshot) => void;
  private remoteStateRef: { current: RemotePeerState };
  private onConnectedCallback?: () => void;

  constructor(
    remoteStateRef: { current: RemotePeerState },
    onSnapshot: (snap: P2PSnapshot) => void,
    onConnectedCallback?: () => void
  ) {
    this.remoteStateRef = remoteStateRef;
    this.onSnapshot = onSnapshot;
    this.onConnectedCallback = onConnectedCallback;
  }

  public getSnapshot(): P2PSnapshot {
    return this.snapshot;
  }

  public updateLocalProfile(name: string, theme: PaperThemeId): void {
    this.localName = sanitizeCallsign(name);
    this.localTheme = theme;
    if (this.dc && this.dc.readyState === 'open') {
      try {
        this.dc.send(
          JSON.stringify({
            t: 'h',
            n: this.localName,
            th: this.localTheme,
          })
        );
      } catch {
        // Ignore transient channel errors
      }
    }
  }

  private emit(partial: Partial<P2PSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...partial };
    this.onSnapshot(this.snapshot);
  }

  public disconnect(): void {
    if (this.dc) {
      this.dc.onopen = null;
      this.dc.onclose = null;
      this.dc.onerror = null;
      this.dc.onmessage = null;
      try {
        this.dc.close();
      } catch {
        // Ignore close errors
      }
      this.dc = null;
    }
    if (this.pc) {
      this.pc.onicecandidate = null;
      this.pc.onicegatheringstatechange = null;
      this.pc.onconnectionstatechange = null;
      this.pc.ondatachannel = null;
      try {
        this.pc.close();
      } catch {
        // Ignore close errors
      }
      this.pc = null;
    }

    this.lastRecvSeq = -1;
    this.remoteStateRef.current.connected = false;
    this.remoteStateRef.current.hasPose = false;

    this.emit({
      status: 'idle',
      role: 'none',
      localCode: '',
      partnerName: '',
      errorMessage: '',
      iceCount: 0,
    });
  }

  private setupPeerConnection(): RTCPeerConnection {
    if (this.pc) {
      this.disconnect();
    }
    const pc = new RTCPeerConnection(RTC_CONFIG);
    this.pc = pc;

    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return;
      const st = pc.connectionState;
      if (st === 'connected') {
        this.remoteStateRef.current.connected = true;
        this.emit({ status: 'connected', errorMessage: '' });
      } else if (st === 'disconnected' || st === 'failed' || st === 'closed') {
        this.remoteStateRef.current.connected = false;
        if (this.snapshot.status === 'connected') {
          this.emit({
            status: 'disconnected',
            errorMessage: 'Partner connection dropped. Create a new Flight ID to reconnect.',
          });
        }
      }
    };

    return pc;
  }

  private attachDataChannel(dc: RTCDataChannel): void {
    this.dc = dc;
    dc.onopen = () => {
      if (this.dc !== dc) return;
      this.remoteStateRef.current.connected = true;
      this.emit({ status: 'connected', errorMessage: '' });
      try {
        dc.send(
          JSON.stringify({
            t: 'h',
            n: this.localName,
            th: this.localTheme,
          })
        );
      } catch {
        // Ignore send error
      }
      if (this.onConnectedCallback) {
        this.onConnectedCallback();
      }
    };

    dc.onclose = () => {
      if (this.dc !== dc) return;
      this.remoteStateRef.current.connected = false;
      if (this.snapshot.status === 'connected') {
        this.emit({
          status: 'disconnected',
          errorMessage: 'Partner left the multiplayer flight.',
        });
      }
    };

    dc.onmessage = (event) => {
      if (typeof event.data !== 'string' || event.data.length > 512) return;
      let msg: Record<string, unknown>;
      try {
        const parsed: unknown = JSON.parse(event.data);
        if (!parsed || typeof parsed !== 'object') return;
        msg = parsed as Record<string, unknown>;
      } catch {
        return;
      }

      const remote = this.remoteStateRef.current;

      if (msg.t === 'h') {
        const nextName = sanitizeCallsign(typeof msg.n === 'string' ? msg.n : remote.name);
        const nextTheme = isPaperTheme(msg.th) ? msg.th : remote.theme;
        remote.name = nextName;
        remote.theme = nextTheme;
        if (this.snapshot.partnerName !== nextName) {
          this.emit({ partnerName: nextName });
        }
        return;
      }

      if (msg.t === 's') {
        const seq = typeof msg.q === 'number' && Number.isFinite(msg.q) ? msg.q : 0;
        // Drop out-of-order stale UDP-like packets
        if (seq > 0 && seq <= this.lastRecvSeq && this.lastRecvSeq - seq < 500) {
          return;
        }
        this.lastRecvSeq = seq;

        const x = Number(msg.x);
        const y = Number(msg.y);
        const z = Number(msg.z);
        const p = Number(msg.p);
        const yw = Number(msg.yw);
        const r = Number(msg.r);
        const spd = Number(msg.sp);
        const sc = Number(msg.sc);

        if (
          !Number.isFinite(x) ||
          !Number.isFinite(y) ||
          !Number.isFinite(z) ||
          !Number.isFinite(p) ||
          !Number.isFinite(yw) ||
          !Number.isFinite(r)
        ) {
          return;
        }

        remote.x = Math.max(-50000, Math.min(50000, x));
        remote.y = Math.max(0, Math.min(300, y));
        remote.z = Math.max(-50000, Math.min(50000, z));
        remote.pitch = Math.max(-1.5, Math.min(1.5, p));
        remote.yaw = yw;
        remote.roll = Math.max(-1.6, Math.min(1.6, r));
        remote.airspeed = Number.isFinite(spd) ? Math.max(5, Math.min(90, spd)) : 26;
        remote.score = Number.isFinite(sc) ? Math.max(0, Math.floor(sc)) : remote.score;
        remote.boostActive = Boolean(msg.b);
        if (isPaperTheme(msg.th)) {
          remote.theme = msg.th;
        }
        remote.lastUpdateMs = performance.now();
        remote.hasPose = true;
      }
    };
  }

  private waitForIceGathering(pc: RTCPeerConnection): Promise<void> {
    return new Promise((resolve) => {
      if (pc.iceGatheringState === 'complete') {
        resolve();
        return;
      }

      let count = 0;
      let resolved = false;
      const done = () => {
        if (resolved) return;
        resolved = true;
        clearTimeout(hardTimeout);
        clearTimeout(softTimeout);
        resolve();
      };

      let softTimeout = window.setTimeout(() => {
        if (count > 0) done();
      }, 1400);

      const hardTimeout = window.setTimeout(done, 2600);

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          count += 1;
          this.emit({ iceCount: count });
          // If we already got a server-reflexive (public IP) candidate, wait briefly for more then finish fast
          if (e.candidate.type === 'srflx') {
            clearTimeout(softTimeout);
            softTimeout = window.setTimeout(done, 450);
          }
        } else {
          done();
        }
      };

      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState === 'complete') {
          done();
        }
      };
    });
  }

  /**
   * Step 1 (Host): Generates a compact Invite Flight ID (OD1-...) to send via WhatsApp.
   */
  public async createHostInvite(callsign: string, theme: PaperThemeId): Promise<string> {
    this.localName = sanitizeCallsign(callsign);
    this.localTheme = theme;
    this.emit({
      status: 'gathering-offer',
      role: 'host',
      localCode: '',
      partnerName: '',
      errorMessage: '',
      iceCount: 0,
    });

    try {
      const pc = this.setupPeerConnection();
      const dc = pc.createDataChannel('origami-flight', {
        ordered: false,
        maxRetransmits: 0,
      });
      this.attachDataChannel(dc);

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await this.waitForIceGathering(pc);

      const localSdp = pc.localDescription?.sdp;
      if (!localSdp) {
        throw new Error('Could not build WebRTC offer.');
      }

      const code = await encodeSignalCode({
        v: 1,
        t: 'o',
        s: compactSdp(localSdp),
        n: this.localName,
        th: this.localTheme,
      });

      this.emit({
        status: 'waiting-answer',
        localCode: code,
        errorMessage: '',
      });
      return code;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create Flight ID.';
      this.emit({ status: 'error', errorMessage: msg });
      throw err;
    }
  }

  /**
   * Step 2 (Guest): Accepts Host's Invite Flight ID (OD1-...) and produces a Reply ID (OD2-...).
   */
  public async acceptInviteAndCreateReply(
    hostCodeRaw: string,
    callsign: string,
    theme: PaperThemeId
  ): Promise<string> {
    this.localName = sanitizeCallsign(callsign);
    this.localTheme = theme;

    const payload = await decodeSignalCode(hostCodeRaw);
    if (payload.t !== 'o') {
      throw new Error(
        'That looks like a Reply ID (OD2-). Paste your partner’s Invite ID (OD1-) here instead.'
      );
    }

    this.remoteStateRef.current.name = payload.n;
    this.remoteStateRef.current.theme = payload.th;

    this.emit({
      status: 'gathering-answer',
      role: 'guest',
      localCode: '',
      partnerName: payload.n,
      errorMessage: '',
      iceCount: 0,
    });

    try {
      const pc = this.setupPeerConnection();
      pc.ondatachannel = (event) => {
        this.attachDataChannel(event.channel);
      };

      await pc.setRemoteDescription({ type: 'offer', sdp: payload.s });
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await this.waitForIceGathering(pc);

      const localSdp = pc.localDescription?.sdp;
      if (!localSdp) {
        throw new Error('Could not build WebRTC reply.');
      }

      const replyCode = await encodeSignalCode({
        v: 1,
        t: 'a',
        s: compactSdp(localSdp),
        n: this.localName,
        th: this.localTheme,
      });

      this.emit({
        status: 'waiting-connect',
        localCode: replyCode,
        partnerName: payload.n,
        errorMessage: '',
      });
      return replyCode;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not join with that Invite ID.';
      this.emit({ status: 'error', errorMessage: msg });
      throw err;
    }
  }

  /**
   * Step 3 (Host): Applies Guest's Reply ID (OD2-...) to complete the direct P2P handshake.
   */
  public async completeHostHandshake(replyCodeRaw: string): Promise<void> {
    if (!this.pc || this.snapshot.role !== 'host') {
      throw new Error('Create your Invite ID first before pasting a Reply ID.');
    }

    const payload = await decodeSignalCode(replyCodeRaw);
    if (payload.t !== 'a') {
      throw new Error(
        'That looks like an Invite ID (OD1-). Ask your partner to send their Reply ID (OD2-).'
      );
    }

    this.remoteStateRef.current.name = payload.n;
    this.remoteStateRef.current.theme = payload.th;
    this.emit({
      partnerName: payload.n,
      errorMessage: '',
    });

    try {
      await this.pc.setRemoteDescription({ type: 'answer', sdp: payload.s });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not complete handshake. Make sure your partner used your latest Invite ID.';
      this.emit({ status: 'error', errorMessage: msg });
      throw err;
    }
  }

  /**
   * Sends compact 20Hz flight telemetry over the open WebRTC DataChannel.
   */
  public sendFlightState(pkt: LocalFlightPacket): void {
    if (!this.dc || this.dc.readyState !== 'open') return;
    // Skip sending if outbound buffer is backed up
    if (this.dc.bufferedAmount > 4096) return;

    this.lastSentSeq += 1;
    try {
      this.dc.send(
        JSON.stringify({
          t: 's',
          q: this.lastSentSeq,
          x: Math.round(pkt.x * 100) / 100,
          y: Math.round(pkt.y * 100) / 100,
          z: Math.round(pkt.z * 100) / 100,
          p: Math.round(pkt.pitch * 1000) / 1000,
          yw: Math.round(pkt.yaw * 1000) / 1000,
          r: Math.round(pkt.roll * 1000) / 1000,
          sp: Math.round(pkt.airspeed * 10) / 10,
          sc: pkt.score,
          b: pkt.boostActive ? 1 : 0,
          th: pkt.theme,
        })
      );
    } catch {
      // Ignore transient send error
    }
  }
}
