import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  Loader2,
  MessageCircle,
  Play,
  RefreshCw,
  Unlink,
  Users,
  X,
} from 'lucide-react';
import { detectCodeKind, P2PSnapshot } from './p2pMultiplayer';

interface MultiplayerModalProps {
  open: boolean;
  snapshot: P2PSnapshot;
  callsign: string;
  onCallsignChange: (next: string) => void;
  onCreateHostInvite: () => Promise<void>;
  onAcceptInvite: (hostCode: string) => Promise<void>;
  onCompleteHandshake: (replyCode: string) => Promise<void>;
  onDisconnect: () => void;
  onClose: () => void;
  onLaunchMultiplayer: () => void;
  onRegroup?: () => void;
  isPlaying: boolean;
}

type ModalTab = 'host' | 'guest';

export const MultiplayerModal: React.FC<MultiplayerModalProps> = ({
  open,
  snapshot,
  callsign,
  onCallsignChange,
  onCreateHostInvite,
  onAcceptInvite,
  onCompleteHandshake,
  onDisconnect,
  onClose,
  onLaunchMultiplayer,
  onRegroup,
  isPlaying,
}) => {
  const [tab, setTab] = useState<ModalTab>('host');
  const [incomingCode, setIncomingCode] = useState<string>('');
  const [localError, setLocalError] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);

  // Sync tab when an active role is already in progress
  useEffect(() => {
    if (!open) return;
    if (snapshot.role === 'host') setTab('host');
    else if (snapshot.role === 'guest') setTab('guest');
  }, [open, snapshot.role]);

  // Auto-generate Host Invite ID the first time user opens the Host tab while idle
  useEffect(() => {
    if (open && tab === 'host' && snapshot.status === 'idle' && !busy) {
      setLocalError('');
      setBusy(true);
      onCreateHostInvite()
        .catch((err) => {
          setLocalError(err instanceof Error ? err.message : 'Could not generate Flight ID.');
        })
        .finally(() => setBusy(false));
    }
  }, [open, tab, snapshot.status, busy, onCreateHostInvite]);

  if (!open) return null;

  const isConnected = snapshot.status === 'connected';
  const isGathering =
    snapshot.status === 'gathering-offer' || snapshot.status === 'gathering-answer';
  const displayedError = localError || snapshot.errorMessage;

  const copyToClipboard = async (text: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleSwitchTab = (nextTab: ModalTab) => {
    if (nextTab === tab) return;
    setLocalError('');
    setIncomingCode('');
    if (snapshot.status !== 'idle' && snapshot.status !== 'connected') {
      onDisconnect();
    }
    setTab(nextTab);
  };

  const handleRegenerateInvite = async () => {
    setLocalError('');
    setIncomingCode('');
    setBusy(true);
    try {
      await onCreateHostInvite();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Could not generate Flight ID.');
    } finally {
      setBusy(false);
    }
  };

  const handleConnectHost = async () => {
    setLocalError('');
    const trimmed = incomingCode.trim();
    if (!trimmed) {
      setLocalError('Paste your partner’s Reply ID (OD2-...) first.');
      return;
    }
    const kind = detectCodeKind(trimmed);
    if (kind === 'offer') {
      setLocalError(
        'That is an Invite ID (OD1-). Switch to the "Join Partner" tab to paste an Invite ID.'
      );
      return;
    }
    setBusy(true);
    try {
      await onCompleteHandshake(trimmed);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Could not connect.');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateGuestReply = async () => {
    setLocalError('');
    const trimmed = incomingCode.trim();
    if (!trimmed) {
      setLocalError('Paste your partner’s Invite ID (OD1-...) first.');
      return;
    }
    const kind = detectCodeKind(trimmed);
    if (kind === 'answer') {
      setLocalError(
        'That is a Reply ID (OD2-). Switch to "Create Flight" if you created the original Invite ID.'
      );
      return;
    }
    setBusy(true);
    try {
      await onAcceptInvite(trimmed);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Could not process Invite ID.');
    } finally {
      setBusy(false);
    }
  };

  const whatsappInviteUrl = snapshot.localCode
    ? `https://wa.me/?text=${encodeURIComponent(
        `Fly with me in Origami Drift! Open Multiplayer → Join Partner and paste this Flight Invite ID:\n\n${snapshot.localCode}`
      )}`
    : '#';

  const whatsappReplyUrl = snapshot.localCode
    ? `https://wa.me/?text=${encodeURIComponent(
        `Here is my Origami Drift Reply ID — paste it in Step 2 to connect our gliders:\n\n${snapshot.localCode}`
      )}`
    : '#';

  return (
    <div
      className="fixed inset-0 z-40 overflow-y-auto overscroll-contain bg-[#2c221e]/40"
      role="dialog"
      aria-modal="true"
      aria-labelledby="p2p-modal-title"
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="min-h-full w-full flex items-center justify-center p-4 sm:p-6">
        <div className="paper-surface-strong paper-card-crease rounded-2xl p-5 sm:p-7 w-full max-w-lg my-auto">
          {/* Header */}
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-medium text-[#6e5a49] mb-1">
                <span>Direct WebRTC P2P</span>
                <span aria-hidden="true">·</span>
                <span>No Server or Database</span>
              </div>
              <h2
                id="p2p-modal-title"
                className="font-display text-2xl sm:text-3xl font-bold text-[#2c221e]"
                style={{ textWrap: 'balance' }}
              >
                Multiplayer Flight
              </h2>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl paper-control-btn text-[#5c493a] hover:text-[#2c221e] cursor-pointer shrink-0"
              aria-label="Close Multiplayer Dialog"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-xs sm:text-sm text-[#4e3e32] leading-relaxed mb-4">
            Exchange a pure WebRTC Flight ID with a friend over WhatsApp or any messenger to fly
            together in the same sky and spot each other on the radar map.
          </p>

          {/* Pilot Callsign Field */}
          <div className="mb-4">
            <label
              htmlFor="pilot-callsign-input"
              className="block text-xs font-semibold text-[#5c493a] mb-1.5"
            >
              Your Pilot Name
            </label>
            <input
              id="pilot-callsign-input"
              type="text"
              maxLength={16}
              value={callsign}
              onChange={(e) => onCallsignChange(e.target.value)}
              placeholder="e.g. PaperHawk"
              className="w-full px-3.5 py-2 rounded-xl paper-control-well text-sm font-semibold text-[#2c221e] placeholder:text-[#8c7a6b] focus:outline-none focus:ring-2 focus:ring-[#FF6B4A]/60"
            />
          </div>

          {/* Connected Active Session Panel */}
          {isConnected ? (
            <div className="rounded-xl paper-control-well p-4 mb-2">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#3D7A5A]" />
                  <span className="text-sm font-bold text-[#2c221e]">
                    Connected with {snapshot.partnerName || 'Partner'}
                  </span>
                </div>
                <span className="text-xs font-mono-num text-[#3D7A5A] font-semibold">
                  P2P Live
                </span>
              </div>
              <p className="text-xs text-[#5c493a] mb-4">
                Your partner appears as a sky-blue origami dart in the 3D world, on your compass
                tape, and on the Sky Radar mini-map.
              </p>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={onLaunchMultiplayer}
                  className="flex-1 min-h-[44px] py-2.5 px-4 rounded-xl bg-gradient-to-b from-[#FF785A] to-[#EB5A3A] hover:from-[#FF6B4A] hover:to-[#DC4E2E] text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>{isPlaying ? 'Return to Flight' : 'Launch Multiplayer Flight'}</span>
                </button>

                {isPlaying && onRegroup && (
                  <button
                    type="button"
                    onClick={() => {
                      onRegroup();
                      onClose();
                    }}
                    className="min-h-[44px] py-2.5 px-3.5 rounded-xl paper-control-btn text-xs font-semibold text-[#2c221e] flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Users className="w-3.5 h-3.5 text-[#2E8BC0]" />
                    <span>Regroup</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onDisconnect}
                  className="min-h-[44px] py-2.5 px-3.5 rounded-xl paper-control-btn text-xs font-semibold text-[#6e5a49] hover:text-[#2c221e] flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  <span>Disconnect</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Role Selector Segmented Control */}
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl paper-control-well mb-4">
                <button
                  type="button"
                  onClick={() => handleSwitchTab('host')}
                  className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    tab === 'host'
                      ? 'paper-control-btn text-[#2c221e]'
                      : 'text-[#6e5a49] hover:text-[#2c221e]'
                  }`}
                >
                  1. Create Flight (Host)
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchTab('guest')}
                  className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    tab === 'guest'
                      ? 'paper-control-btn text-[#2c221e]'
                      : 'text-[#6e5a49] hover:text-[#2c221e]'
                  }`}
                >
                  2. Join Partner
                </button>
              </div>

              {/* TAB A: HOST FLOW */}
              {tab === 'host' && (
                <div className="space-y-4">
                  {/* Step 1: Generated Invite ID */}
                  <div className="rounded-xl paper-control-well p-3.5">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-xs font-bold text-[#2c221e]">
                        Step 1 · Share Your Invite ID
                      </span>
                      <button
                        type="button"
                        onClick={handleRegenerateInvite}
                        disabled={isGathering || busy}
                        className="text-[11px] font-semibold text-[#5c493a] hover:text-[#2c221e] flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        title="Generate a fresh Flight ID"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${isGathering ? 'animate-spin' : ''}`}
                        />
                        <span>New ID</span>
                      </button>
                    </div>

                    {isGathering || !snapshot.localCode ? (
                      <div className="flex items-center gap-2 py-3 text-xs text-[#5c493a]">
                        <Loader2 className="w-4 h-4 animate-spin text-[#FF6B4A]" />
                        <span>
                          Generating peer-to-peer Flight ID
                          {snapshot.iceCount > 0 ? ` (${snapshot.iceCount} routes found)` : '...'}
                        </span>
                      </div>
                    ) : (
                      <>
                        <textarea
                          readOnly
                          rows={2}
                          value={snapshot.localCode}
                          onFocus={(e) => e.currentTarget.select()}
                          className="w-full px-3 py-2 rounded-lg bg-[#faf6f0]/80 border border-[#cbb69e]/70 text-[11px] font-mono-num text-[#2c221e] resize-none mb-2.5 focus:outline-none"
                          aria-label="Your Host Invite Flight ID"
                        />

                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => copyToClipboard(snapshot.localCode)}
                            className="flex-1 min-h-[40px] py-2 px-3 rounded-xl paper-control-btn text-xs font-semibold text-[#2c221e] flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            {copied ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-[#3D7A5A]" />
                                <span>Copied ID!</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5 text-[#FF6B4A]" />
                                <span>Copy Invite ID</span>
                              </>
                            )}
                          </button>

                          <a
                            href={whatsappInviteUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex-1 min-h-[40px] py-2 px-3 rounded-xl bg-[#2E7D5B] hover:bg-[#25694B] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>Send on WhatsApp</span>
                          </a>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Step 2: Paste Partner's Reply ID */}
                  <div className="rounded-xl paper-control-well p-3.5">
                    <label
                      htmlFor="host-reply-input"
                      className="block text-xs font-bold text-[#2c221e] mb-1.5"
                    >
                      Step 2 · Paste Partner’s Reply ID (OD2-...)
                    </label>
                    <textarea
                      id="host-reply-input"
                      rows={2}
                      value={incomingCode}
                      onChange={(e) => {
                        setIncomingCode(e.target.value);
                        setLocalError('');
                      }}
                      placeholder="Paste the Reply ID your partner sent back on WhatsApp..."
                      className="w-full px-3 py-2 rounded-lg bg-[#faf6f0]/85 border border-[#cbb69e]/70 text-xs font-mono-num text-[#2c221e] placeholder:font-sans placeholder:text-[#8c7a6b] resize-none mb-2.5 focus:outline-none focus:ring-2 focus:ring-[#FF6B4A]/60"
                    />
                    <button
                      type="button"
                      onClick={handleConnectHost}
                      disabled={busy || isGathering || !snapshot.localCode || !incomingCode.trim()}
                      className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-gradient-to-b from-[#FF785A] to-[#EB5A3A] hover:from-[#FF6B4A] hover:to-[#DC4E2E] disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                    >
                      {busy ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Connecting Peer-to-Peer...</span>
                        </>
                      ) : (
                        <>
                          <Link2 className="w-4 h-4" />
                          <span>Connect &amp; Fly Together</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              {/* TAB B: GUEST / JOIN FLOW */}
              {tab === 'guest' && (
                <div className="space-y-4">
                  {/* Step 1: Paste Host Invite ID */}
                  <div className="rounded-xl paper-control-well p-3.5">
                    <label
                      htmlFor="guest-invite-input"
                      className="block text-xs font-bold text-[#2c221e] mb-1.5"
                    >
                      Step 1 · Paste Partner’s Invite ID (OD1-...)
                    </label>
                    <textarea
                      id="guest-invite-input"
                      rows={2}
                      value={incomingCode}
                      onChange={(e) => {
                        setIncomingCode(e.target.value);
                        setLocalError('');
                      }}
                      placeholder="Paste the Invite ID your partner shared on WhatsApp..."
                      className="w-full px-3 py-2 rounded-lg bg-[#faf6f0]/85 border border-[#cbb69e]/70 text-xs font-mono-num text-[#2c221e] placeholder:font-sans placeholder:text-[#8c7a6b] resize-none mb-2.5 focus:outline-none focus:ring-2 focus:ring-[#FF6B4A]/60"
                    />
                    <button
                      type="button"
                      onClick={handleGenerateGuestReply}
                      disabled={busy || isGathering || !incomingCode.trim()}
                      className="w-full min-h-[42px] py-2.5 px-4 rounded-xl bg-gradient-to-b from-[#FF785A] to-[#EB5A3A] hover:from-[#FF6B4A] hover:to-[#DC4E2E] disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                    >
                      {isGathering || busy ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Creating Your Reply ID...</span>
                        </>
                      ) : (
                        <>
                          <Link2 className="w-4 h-4" />
                          <span>Generate My Reply ID</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Step 2: Send Reply ID back to Host */}
                  {snapshot.role === 'guest' && snapshot.localCode && (
                    <div className="rounded-xl paper-control-well p-3.5">
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="text-xs font-bold text-[#2c221e]">
                          Step 2 · Send Reply ID Back to {snapshot.partnerName || 'Partner'}
                        </span>
                        <span className="text-[11px] font-semibold text-[#2E8BC0]">
                          Waiting to connect
                        </span>
                      </div>
                      <textarea
                        readOnly
                        rows={2}
                        value={snapshot.localCode}
                        onFocus={(e) => e.currentTarget.select()}
                        className="w-full px-3 py-2 rounded-lg bg-[#faf6f0]/80 border border-[#cbb69e]/70 text-[11px] font-mono-num text-[#2c221e] resize-none mb-2.5 focus:outline-none"
                        aria-label="Your Reply Flight ID"
                      />
                      <div className="flex flex-wrap gap-2 mb-2">
                        <button
                          type="button"
                          onClick={() => copyToClipboard(snapshot.localCode)}
                          className="flex-1 min-h-[40px] py-2 px-3 rounded-xl paper-control-btn text-xs font-semibold text-[#2c221e] flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          {copied ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[#3D7A5A]" />
                              <span>Copied Reply!</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5 text-[#FF6B4A]" />
                              <span>Copy Reply ID</span>
                            </>
                          )}
                        </button>

                        <a
                          href={whatsappReplyUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-1 min-h-[40px] py-2 px-3 rounded-xl bg-[#2E7D5B] hover:bg-[#25694B] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>Reply on WhatsApp</span>
                        </a>
                      </div>
                      <p className="text-[11px] text-[#5c493a]">
                        As soon as {snapshot.partnerName || 'your partner'} pastes this Reply ID,
                        both gliders connect automatically.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* Error Feedback */}
          {displayedError && (
            <div
              role="alert"
              className="mt-3 rounded-xl bg-[#FF6B4A]/12 border border-[#FF6B4A]/40 px-3.5 py-2.5 text-xs font-medium text-[#9B2C17]"
            >
              {displayedError}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
