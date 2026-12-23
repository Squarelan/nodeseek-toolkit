import { useEffect, useRef, useState } from 'preact/hooks';
import { MarkdownToolbar } from '@ns-shared/components/MarkdownToolbar';
import { StickerPicker } from '@ns-shared/components/StickerPicker';
import type { AppleUiSettings } from '@ns-shared/types/nodeseek';
import { renderBasicMarkdown } from '@ns-shared/services/nodeseek-api';
import { extractImagesFromDataTransfer, uploadToNodeImage } from '@ns-shared/services/nodeimage';
import { clearDraft, loadDraft, saveDraft } from '@ns-shared/services/storage';
import { IconClose, IconEye, IconImage, IconSend, IconSmile } from './Icons';
import { applyComposerTarget, type ComposerTarget, type EditCommentSession } from '@ns-shared/utils/reply-composer';

export interface ReplyTarget extends ComposerTarget {
  postId: number;
}

interface ReplyComposerProps {
  commentsPerPage?: number;
  postId: number;
  locked?: boolean;
  isLoggedIn: boolean;
  replyTarget: ReplyTarget | null;
  settings: AppleUiSettings;
  onClearTarget: () => void;
  onSubmitComment: (content: string, editCommentId?: number, editFloor?: number) => Promise<boolean>;
  onSaveNodeImageKey: (key: string) => void;
  onToast: (text: string, tone?: 'default' | 'success' | 'error' | 'warning') => void;
}

export function ReplyComposer({
  commentsPerPage = 10,
  postId,
  locked,
  isLoggedIn,
  replyTarget,
  settings,
  onClearTarget,
  onSubmitComment,
  onSaveNodeImageKey,
  onToast,
}: ReplyComposerProps) {
  const draftKey = `post:${postId}`;
  const [content, setContent] = useState(() => loadDraft(draftKey));
  const [expanded, setExpanded] = useState(false);
  const [showStickers, setShowStickers] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const focusTimerRef = useRef<number | null>(null);
  const normalDraftRef = useRef(content);
  const [editSession, setEditSession] = useState<EditCommentSession | null>(null);
  const contentRef = useRef(content);
  contentRef.current = content;
  if (!editSession && replyTarget?.mode !== 'edit') normalDraftRef.current = content;
  const contextRef = useRef({ postId, replyTarget, generation: 0 });
  const submittingRef = useRef(false);
  const uploadingRef = useRef(false);
  if (contextRef.current.postId !== postId || contextRef.current.replyTarget !== replyTarget) {
    contextRef.current = { postId, replyTarget, generation: contextRef.current.generation + 1 };
    submittingRef.current = false;
    uploadingRef.current = false;
  }

  useEffect(() => {
    return () => {
      contextRef.current.generation++;
      if (focusTimerRef.current !== null) window.clearTimeout(focusTimerRef.current);
    };
  }, []);

  // React to reply/quote/edit target selection
  useEffect(() => {
    setSubmitting(false);
    setUploading(false);
    if (!replyTarget) {
      if (editSession) {
        setEditSession(null);
        setContent(normalDraftRef.current);
      }
      return;
    }
    setExpanded(true);
    if (replyTarget.mode === 'edit' && !editSession) {
      normalDraftRef.current = content;
      saveDraft(draftKey, content);
    }
    const applied = applyComposerTarget({ content, editSession }, replyTarget, postId, commentsPerPage);
    setEditSession(applied.editSession);
    setContent(applied.content);
    if (applied.insertedIntoEditLabel && applied.editSession) {
      onToast(`正在编辑 #${applied.editSession.floorIndex} 楼 · ${applied.insertedIntoEditLabel}`);
    }
    const t = window.setTimeout(() => {
      const ta = textareaRef.current;
      if (ta) {
        ta.focus();
        ta.setSelectionRange(ta.value.length, ta.value.length);
      }
    }, 30);
    return () => window.clearTimeout(t);
  }, [replyTarget, postId]);

  // Persist draft (not during edit mode)
  useEffect(() => {
    if (editSession || replyTarget?.mode === 'edit') return;
    const t = setTimeout(() => saveDraft(draftKey, normalDraftRef.current), 350);
    return () => clearTimeout(t);
  }, [content, draftKey, replyTarget?.mode, editSession]);

  // Auto-resize textarea
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(200, Math.max(expanded ? 64 : 26, ta.scrollHeight))}px`;
  }, [content, expanded]);

  const insertAtCursor = (text: string) => {
    const ta = textareaRef.current;
    if (!ta) {
      setContent((prev) => prev + text);
      return;
    }
    const start = ta.selectionStart ?? content.length;
    const end = ta.selectionEnd ?? content.length;
    const next = content.slice(0, start) + text + content.slice(end);
    setContent(next);
    setExpanded(true);
    if (focusTimerRef.current !== null) window.clearTimeout(focusTimerRef.current);
    focusTimerRef.current = window.setTimeout(() => {
      focusTimerRef.current = null;
      ta.focus();
      const pos = start + text.length;
      ta.setSelectionRange(pos, pos);
    }, 0);
  };

  const handleUploadFiles = async (files: File[]) => {
    if (files.length === 0 || uploadingRef.current || submittingRef.current || locked || !isLoggedIn) return;
    const generation = contextRef.current.generation;
    uploadingRef.current = true;
    setExpanded(true);
    setUploading(true);
    for (const file of files) {
      const placeholder = `\n![正在上传 ${file.name || '图片'} 到 NodeImage...]()\n`;
      setContent((prev) => prev + placeholder);
      try {
        const res = await uploadToNodeImage(file, settings, (freshKey) => {
          onSaveNodeImageKey(freshKey);
        });
        if (generation !== contextRef.current.generation) return;
        const inserted =
          settings.nodeImageFormat === 'direct' ? `\n${res.directUrl}\n` : `\n${res.markdown}\n`;
        setContent((prev) => prev.replace(placeholder, inserted));
        onToast('图片已上传至 NodeImage', 'success');
      } catch (err) {
        if (generation !== contextRef.current.generation) return;
        setContent((prev) => prev.replace(placeholder, ''));
        onToast(err instanceof Error ? err.message : 'NodeImage 上传失败', 'error');
      }
    }
    uploadingRef.current = false;
    setUploading(false);
  };

  const handlePaste = (e: ClipboardEvent) => {
    const imgs = extractImagesFromDataTransfer(e.clipboardData);
    if (imgs.length > 0) {
      e.preventDefault();
      void handleUploadFiles(imgs);
    }
  };

  const handleDrop = (e: DragEvent) => {
    const imgs = extractImagesFromDataTransfer(e.dataTransfer);
    if (imgs.length > 0) {
      e.preventDefault();
      void handleUploadFiles(imgs);
    }
  };

  const handleSend = async () => {
    // An edit selection may render before its effect has populated the editor.
    if (replyTarget?.mode === 'edit' && editSession?.commentId !== replyTarget.commentId) return;
    const trimmed = content.trim();
    if (!trimmed || submittingRef.current || uploadingRef.current || locked || !isLoggedIn) return;
    const generation = contextRef.current.generation;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const ok = await onSubmitComment(
        trimmed,
        editSession?.commentId,
        editSession?.floorIndex
      );
      if (generation !== contextRef.current.generation) return;
      if (ok) {
        if (contentRef.current !== content) return;
        if (editSession) {
          setContent(normalDraftRef.current);
        } else {
          normalDraftRef.current = '';
          setContent('');
          clearDraft(draftKey);
        }
        onClearTarget();
        setShowStickers(false);
        setShowPreview(false);
        setExpanded(false);
      }
    } finally {
      if (generation === contextRef.current.generation) {
        submittingRef.current = false;
        setSubmitting(false);
      }
    }
  };

  if (!isLoggedIn) {
    return (
      <div class="ns-composer-dock">
        <div
          class="ns-composer-box"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 14px' }}
        >
          <span style={{ fontSize: '13px', color: 'var(--ns-text-secondary)' }}>登录后可参与回复与互动</span>
          <a href="/signIn.html" class="ns-btn ns-btn-primary ns-btn-sm">
            去登录
          </a>
        </div>
      </div>
    );
  }

  if (locked) {
    return (
      <div class="ns-composer-dock">
        <div
          class="ns-composer-box"
          style={{ textAlign: 'center', fontSize: '13px', color: 'var(--ns-text-tertiary)', padding: '10px' }}
        >
          该帖子已锁定，暂不支持新回复
        </div>
      </div>
    );
  }

  return (
    <div
      class="ns-composer-dock"
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
    >
      {replyTarget && (
        <div class="ns-composer-reply-bar">
          <span>
            {editSession
              ? `正在编辑 #${editSession.floorIndex} 楼`
              : replyTarget.mode === 'quote'
                ? `引用回复 @${replyTarget.authorName} (#${replyTarget.floorIndex})`
                : `回复 @${replyTarget.authorName} (#${replyTarget.floorIndex})`}
          </span>
          <button
            type="button"
            class="ns-icon-btn"
            style={{ width: '22px', height: '22px', color: 'inherit' }}
            onClick={() => {
              if (editSession) setContent(normalDraftRef.current);
              onClearTarget();
            }}
            aria-label="取消回复对象"
          >
            <IconClose size={13} />
          </button>
        </div>
      )}

      <div class="ns-composer-box">
        {showPreview ? (
          <div
            class="ns-prose"
            style={{ minHeight: '64px', maxHeight: '200px', overflowY: 'auto', padding: '4px 2px', fontSize: '14px' }}
            dangerouslySetInnerHTML={{
              __html: content.trim()
                ? renderBasicMarkdown(content)
                : '<p style="color:var(--ns-text-tertiary)">暂无内容可预览</p>',
            }}
          />
        ) : (
          <textarea
            ref={textareaRef}
            class="ns-composer-textarea"
            rows={expanded ? 3 : 1}
            value={content}
            placeholder="写下你的回复… 支持粘贴或拖拽图片自动上传 NodeImage"
            onFocus={() => setExpanded(true)}
            onInput={(e) => setContent((e.target as HTMLTextAreaElement).value)}
            onPaste={handlePaste}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
                e.preventDefault();
                void handleSend();
              }
            }}
          />
        )}

        {(expanded || content.trim().length > 0) && (
          <div class="ns-composer-toolbar">
            <div class="ns-composer-tools ns-composer-tools-anchor">
              <button
                type="button"
                class="ns-icon-btn"
                style={{ width: '30px', height: '30px' }}
                title="上传图片至 NodeImage（支持粘贴/拖拽）"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading || submitting}
              >
                <IconImage size={16} />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => {
                  const input = e.target as HTMLInputElement;
                  const files = input.files ? Array.from(input.files) : [];
                  input.value = '';
                  void handleUploadFiles(files);
                }}
              />

              <button
                type="button"
                class="ns-icon-btn"
                style={{
                  width: '30px',
                  height: '30px',
                  color: showStickers ? 'var(--ns-accent)' : undefined,
                  background: showStickers ? 'var(--ns-accent-soft)' : undefined,
                }}
                title="选择表情"
                onClick={() => setShowStickers((v) => !v)}
              >
                <IconSmile size={16} />
              </button>

              <button
                type="button"
                class="ns-icon-btn"
                style={{
                  width: '30px',
                  height: '30px',
                  color: showPreview ? 'var(--ns-accent)' : undefined,
                  background: showPreview ? 'var(--ns-accent-soft)' : undefined,
                }}
                title="切换预览"
                onClick={() => setShowPreview((v) => !v)}
              >
                <IconEye size={16} />
              </button>

              <MarkdownToolbar onInsert={insertAtCursor} disabled={submitting || uploading} />

              {uploading && (
                <span style={{ fontSize: '12px', color: 'var(--ns-accent)', marginLeft: '4px' }}>
                  正在上传至 NodeImage…
                </span>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '11.5px', color: 'var(--ns-text-tertiary)' }}>⌘/Ctrl + Enter</span>
              <button
                type="button"
                class="ns-btn ns-btn-primary ns-btn-sm"
                disabled={submitting || uploading || !content.trim()}
                onClick={() => void handleSend()}
              >
                <IconSend size={13} />
                <span>{submitting ? '发送中…' : editSession ? '保存修改' : '发送'}</span>
              </button>
            </div>
          </div>
        )}

      </div>

      {showStickers && (
        <StickerPicker
          settings={settings}
          variant="popover"
          popoverAlign="right"
          onSelect={(md) => insertAtCursor(md)}
          onSaveNodeImageKey={onSaveNodeImageKey}
          onToast={onToast}
          onClose={() => setShowStickers(false)}
        />
      )}
    </div>
  );
}
