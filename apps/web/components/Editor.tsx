'use client';

import React, { useEffect, useState, useRef } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCursor from '@tiptap/extension-collaboration-cursor';
import Placeholder from '@tiptap/extension-placeholder';
import Link from '@tiptap/extension-link';
import NextLink from 'next/link';
import { Users, AlertCircle } from 'lucide-react';
import { createCollabSession, CollabSession } from '@/lib/collab/provider';
import { PresenceRail } from './PresenceRail';
import { VersionHistory } from './VersionHistory';
import { ConnectionPill } from './ConnectionPill';
import { EditorToolbar } from './EditorToolbar';
import { useSessionUi } from '@/stores/useSessionUi';
import { canWrite, type Role, type UserProfile } from '@marginalia/shared';

interface EditorProps {
  docId: string;
  slug: string;
  initialTitle: string;
  role: Role;
  user: UserProfile;
}

export function Editor({ docId, slug, initialTitle, role, user }: EditorProps) {
  const [collab, setCollab] = useState<CollabSession | null>(null);
  const [title, setTitle] = useState(initialTitle);
  const { connectionState, setConnectionState, setSyncSummary, setPeers, setReconnectCountdown, readOnlyNotice, setReadOnlyNotice } = useSessionUi();
  const typingTimerRef = useRef<NodeJS.Timeout | null>(null);
  // Role can change mid-session (AppFlow §6); the server drops writes after a downgrade
  const [liveRole, setLiveRole] = useState<Role>(role);
  const [revoked, setRevoked] = useState(false);
  const isEditable = canWrite(liveRole) && !revoked;

  // 1. Initialize local-first collaborative session (Y.Doc + IDB + WebsocketProvider)
  useEffect(() => {
    setLiveRole(role);
    setRevoked(false);
    setReadOnlyNotice(null);
    const session = createCollabSession(docId, user, role, {
      onStateChange: (state) => setConnectionState(state),
      onSyncSummary: (summary) => setSyncSummary(summary),
      onCountdown: (sec) => setReconnectCountdown(sec),
      onAuthMessage: (reason) => {
        if (reason.startsWith('ROLE_CHANGED:')) {
          const newRole = reason.slice('ROLE_CHANGED:'.length) as Role;
          setLiveRole(newRole);
          setReadOnlyNotice(canWrite(newRole) ? null : 'Your access to this note was changed to view only.');
        } else if (reason === 'ACCESS_REVOKED') {
          setRevoked(true);
          setReadOnlyNotice('You no longer have access to this note. What you see is a local copy only.');
        } else if (reason === 'DOC_TOO_LARGE') {
          setReadOnlyNotice('This note is at its size limit. Split it into two notes.');
        }
      },
    });

    setCollab(session);

    // Title synchronization via Y.Doc meta map
    const metaMap = session.ydoc.getMap('meta');
    const onMetaChange = () => {
      const remoteTitle = metaMap.get('title') as string | undefined;
      if (remoteTitle !== undefined) {
        setTitle(remoteTitle);
      }
    };
    metaMap.observe(onMetaChange);

    // Track peer awareness states for PresenceRail
    const awareness = session.wsProvider.awareness;
    const updatePeers = () => {
      const states = awareness.getStates();
      const peerList: any[] = [];
      const editorDom = document.querySelector('.ProseMirror');
      const editorRect = editorDom?.getBoundingClientRect();

      states.forEach((val: any, clientId: number) => {
        if (clientId === session.ydoc.clientID) return; // exclude own tick
        if (val?.user) {
          // Attempt to locate DOM caret for pixel-perfect vertical offset
          let offsetTop = 60;
          if (editorRect) {
            const carets = document.querySelectorAll('.collaboration-cursor__caret');
            carets.forEach((c) => {
              const label = c.querySelector('.collaboration-cursor__label');
              if (label?.textContent === val.user.name) {
                const cRect = c.getBoundingClientRect();
                offsetTop = Math.max(20, cRect.top - editorRect.top + 80);
              }
            });
          }

          peerList.push({
            id: val.user.id || String(clientId),
            name: val.user.name || 'Anonymous',
            color: val.user.color || '#1F7A5C',
            role: val.user.role || 'viewer',
            offsetTop,
            isTyping: Boolean(val.isTyping),
          });
        }
      });
      setPeers(peerList);
    };

    awareness.on('change', updatePeers);

    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      awareness.off('change', updatePeers);
      metaMap.unobserve(onMetaChange);
      session.destroy();
      setCollab(null);
    };
  }, [docId, user.id, role]);

  // 2. TipTap Editor initialization (mounted editable immediately, <16ms)
  const editor = useEditor(
    {
      // This client component is still server-rendered; rendering the editor there causes a
      // hydration mismatch (TipTap logs "SSR has been detected").
      immediatelyRender: false,
      editable: isEditable,
      autofocus: 'end',
      onUpdate: () => {
        // T6.2: 400ms typing throttle
        if (collab) {
          collab.wsProvider.awareness.setLocalStateField('isTyping', true);
          if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
          typingTimerRef.current = setTimeout(() => {
            if (collab) {
              collab.wsProvider.awareness.setLocalStateField('isTyping', false);
            }
          }, 400);
        }
      },
      extensions: collab
        ? [
            StarterKit.configure({
              history: false, // Yjs owns undo/redo
            }),
            Collaboration.configure({
              document: collab.ydoc,
              field: 'default',
            }),
            CollaborationCursor.configure({
              provider: collab.wsProvider,
              user: {
                name: user.name,
                color: collab.wsProvider.awareness.getLocalState()?.user?.color || '#2C4BD8',
              },
              // y-prosemirror's default tints remote selections at 44% (`${color}70`), which buries
              // text under dark presence hues. 0x24 = 14% alpha keeps text >= 4.5:1 (Design §13).
              selectionRender: (u: { color: string }) => ({
                style: `background-color: ${u.color}24`,
                class: 'ProseMirror-yjs-selection',
              }),
            }),
            Placeholder.configure({
              placeholder: 'Start writing.',
            }),
            Link.configure({
              openOnClick: false,
            }),
          ]
        : [
            StarterKit.configure({ history: false }),
            Placeholder.configure({ placeholder: 'Start writing.' }),
          ],
      editorProps: {
        attributes: {
          class: 'focus:outline-none min-h-[400px]',
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-label': title,
        },
      },
    },
    [collab]
  );

  // Undo/redo: TipTap's Collaboration extension binds Mod-z / Mod-y / Shift-Mod-z to
  // y-prosemirror's undo, which only tracks this client's own edits (scoped undo).

  useEffect(() => {
    editor?.setEditable(isEditable);
  }, [editor, isEditable]);

  const handleTitleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newTitle = e.target.value;
    setTitle(newTitle);
    if (collab && isEditable) {
      collab.ydoc.getMap('meta').set('title', newTitle);
    }
  };

  return (
    <div className="flex-1 w-full max-w-[1040px] mx-auto px-6 py-10 flex gap-4">
      {/* Floating Quiet Toolbar */}
      <div className="w-10 shrink-0 hidden md:block">
        <EditorToolbar editor={editor} readOnly={!isEditable} />
      </div>

      {/* Living Margin Presence Rail */}
      <PresenceRail />

      {/* Main Manuscript Text Column (68ch measure per Design §4) */}
      <div className="flex-1 max-w-[68ch]">
        {/* Document Top Bar: Role badge & Share Sheet Intercept Link */}
        <div className="flex items-center justify-between mb-4 pb-2 border-b border-[#E3E5EA]/60">
          <span className="text-xs text-[#8A9099] font-mono capitalize">
            {role}
          </span>
          <div className="flex items-center gap-2">
          <VersionHistory docId={docId} ydoc={collab?.ydoc ?? null} canRestore={isEditable} />
          <NextLink
            href={`/d/${slug}/share`}
            className="text-xs text-[#4A4F58] hover:text-[#2C4BD8] font-medium flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] border border-[#E3E5EA] hover:border-[#2C4BD8] transition-colors"
          >
            <Users className="w-3.5 h-3.5" />
            <span>Share</span>
          </NextLink>
          </div>
        </div>

        {/* Read-only or Permission Revoked Notice */}
        {readOnlyNotice && (
          <div className="mb-6 p-3 rounded-[4px] bg-[#8A5A00]/10 border border-[#8A5A00]/20 text-[#8A5A00] text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{readOnlyNotice}</span>
          </div>
        )}

        {/* Document Title Header */}
        <input
          type="text"
          value={title}
          onChange={handleTitleChange}
          readOnly={!isEditable}
          aria-label="Document Title"
          placeholder="Untitled"
          className="w-full font-serif font-semibold text-3xl mb-8 bg-transparent text-[#14161A] placeholder:text-[#8A9099] border-none focus:outline-none"
        />

        {/* Editor Surface — No bordered card box */}
        <EditorContent editor={editor} />
      </div>

      {/* Connection Pill */}
      <ConnectionPill onRetry={collab?.retryConnect} />
    </div>
  );
}
