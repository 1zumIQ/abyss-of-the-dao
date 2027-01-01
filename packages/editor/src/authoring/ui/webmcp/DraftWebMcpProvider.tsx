'use client';
import { offerWebMcpTools, type WebMcpTool } from '@daoyuan/webmcp/registration';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { useEffectRunner } from '@daoyuan/effect-kit/react';

import type { WorkshopAuthoringEditorReadModelV1 } from '@daoyuan/editor/authoring/domain';

import type { DraftReleaseCommandResult } from '../state/release-command';
import type { DraftMutationCoordinator } from '../state/draft-mutation-coordinator';
import type {
  CurrentDraftSectionBinding,
  CurrentDraftSectionTarget,
} from './draft-tool-contracts';
import type { WorkshopDraftToolApi } from './draft-tool-api';

type CurrentSectionPort<Value> = Omit<CurrentDraftSectionBinding<Value>, 'token' | 'isCurrent'>;

type RegisterCurrentSectionPort = <Value>(
  port: CurrentSectionPort<Value>,
) => () => void;

type DraftWebMcpBindingContextValue = Readonly<{
  registerCurrentSection: RegisterCurrentSectionPort;
  registerStructuralAnchor: (sectionId: string) => () => void;
}>;

const DraftWebMcpBindingContext = createContext<DraftWebMcpBindingContextValue | null>(null);

function ignoreReleaseCommand(): void {}

type DraftTools = typeof import('./workshop-draft-tools');

/** Offers the tools `create` answers while its identity is unchanged, or none for `null`. */
function useDraftTools(create: ((tools: DraftTools) => readonly WebMcpTool[]) | null): void {
  const runner = useEffectRunner();
  useEffect(() => {
    if (create === null) return undefined;
    return offerWebMcpTools(
      'Workshop Draft',
      portStep(() => import('./workshop-draft-tools')).pipe(Effect.map(create)),
      { runner },
    );
  }, [create, runner]);
}

export interface DraftWebMcpProviderProps extends PropsWithChildren {
  coordinator: DraftMutationCoordinator;
  editor?: WorkshopAuthoringEditorReadModelV1;
  api?: Partial<WorkshopDraftToolApi>;
  applyReleaseCommand?: (result: DraftReleaseCommandResult) => void;
  /** Exposes script-specific actions only while script editing is available. */
  scriptEditingEnabled?: boolean;
}

export function DraftWebMcpProvider({
  api,
  children,
  coordinator,
  editor,
  applyReleaseCommand = ignoreReleaseCommand,
  scriptEditingEnabled = false,
}: DraftWebMcpProviderProps) {
  const bindingSequence = useRef(0);
  const bindingRef = useRef<CurrentDraftSectionBinding | null>(null);
  const structuralAnchorSequence = useRef(0);
  const structuralAnchorsRef = useRef(new Map<number, string>());
  const [currentBinding, setCurrentBinding] = useState<CurrentDraftSectionBinding | null>(null);

  const registerCurrentSection = useCallback<RegisterCurrentSectionPort>((port) => {
    bindingSequence.current += 1;
    const token = `draft-section-binding-${bindingSequence.current}`;
    const binding: CurrentDraftSectionBinding = Object.freeze({
      ...port,
      token,
      isCurrent: () => bindingRef.current?.token === token,
    });
    bindingRef.current = binding;
    setCurrentBinding(binding);
    return () => {
      if (bindingRef.current?.token !== token) return;
      bindingRef.current = null;
      setCurrentBinding(null);
    };
  }, []);

  const getCurrentBinding = useCallback(
    () => bindingRef.current,
    [],
  );
  const registerStructuralAnchor = useCallback((sectionId: string) => {
    structuralAnchorSequence.current += 1;
    const token = structuralAnchorSequence.current;
    structuralAnchorsRef.current.set(token, sectionId);
    return () => {
      structuralAnchorsRef.current.delete(token);
    };
  }, []);
  const getStructuralAnchor = useCallback(() => {
    const anchors = [...structuralAnchorsRef.current.values()];
    return anchors.at(-1) ?? null;
  }, []);
  const invalidateCurrentBinding = useCallback((token: string) => {
    if (bindingRef.current?.token !== token) return;
    bindingRef.current = null;
    setCurrentBinding(null);
  }, []);

  const editorRef = useRef(editor);
  useEffect(() => { editorRef.current = editor; }, [editor]);
  const draftId = editor?.draft.draftId;
  // A tool keeps its registration while nothing it depends on changes, so the
  // lifetimes below name facts of the editor, never the editor a refresh replaces.
  const runtime = useMemo(() => (draftId === undefined ? null : {
    api,
    coordinator,
    draftId,
    getEditor: () => editorRef.current!,
    getCurrentBinding,
    getStructuralAnchor,
    invalidateCurrentBinding,
    applyReleaseCommand,
  }), [api, applyReleaseCommand, coordinator, draftId, getCurrentBinding, getStructuralAnchor, invalidateCurrentBinding]);
  const editing = editor !== undefined && !editor.draft.frozen;
  const canEdit = editing && editor.permissions.canEdit;
  const canValidate = editing && editor.permissions.canValidate;
  const canSubmit = editing && editor.permissions.canSubmit;

  useDraftTools(useMemo(() => runtime && ((tools) => (
    tools.createDraftReadTools(tools.createDraftToolRuntime(runtime))
  )), [runtime]));
  useDraftTools(useMemo(() => runtime && currentBinding && ((tools) => (
    tools.createDraftSectionTools(tools.createDraftToolRuntime(runtime), currentBinding, editing)
  )), [currentBinding, editing, runtime]));
  useDraftTools(useMemo(() => runtime && ((tools) => (
    tools.createDraftChangeTools(tools.createDraftToolRuntime(runtime), { canEdit, canValidate, canSubmit, scriptEditingEnabled })
  )), [canEdit, canSubmit, canValidate, runtime, scriptEditingEnabled]));

  const bindingContext = useMemo(() => ({
    registerCurrentSection,
    registerStructuralAnchor,
  }), [registerCurrentSection, registerStructuralAnchor]);

  return (
    <DraftWebMcpBindingContext.Provider value={bindingContext}>
      {children}
    </DraftWebMcpBindingContext.Provider>
  );
}

/**
 * Binds only the current mounted text/document section. Tool definitions,
 * permissions, revision ordering, and registration stay owned by the Draft provider.
 */
export function useDraftWebMcpSectionPort<Value>({
  editable,
  onTargetRemoved,
  sectionId,
  target,
  valueSchema,
}: CurrentSectionPort<Value>): void {
  const context = useContext(DraftWebMcpBindingContext);
  const onTargetRemovedRef = useRef(onTargetRemoved);
  useEffect(() => {
    onTargetRemovedRef.current = onTargetRemoved;
  }, [onTargetRemoved]);
  const notifyTargetRemoved = useCallback(() => {
    onTargetRemovedRef.current?.();
  }, []);
  const targetKind = target.kind;
  const targetLabel = target.label;
  const currentIdentity = 'identity' in target ? target.identity : null;
  const stableTarget = useMemo<CurrentDraftSectionTarget>(() => (
    targetKind === 'entry' || targetKind === 'style'
      ? { kind: targetKind, label: targetLabel, identity: currentIdentity! }
      : { kind: targetKind, label: targetLabel }
  ), [currentIdentity, targetKind, targetLabel]);

  useEffect(() => {
    if (!context) return undefined;
    return context.registerCurrentSection({
      sectionId,
      target: stableTarget,
      valueSchema,
      editable,
      onTargetRemoved: notifyTargetRemoved,
    });
  }, [
    editable,
    context,
    notifyTargetRemoved,
    sectionId,
    stableTarget,
    valueSchema,
  ]);
}

/**
 * Gives structural mutations one section that this page actually mounted.
 * Pseudo-sections remain anchors only and never become current editable values.
 */
export function useDraftWebMcpStructuralAnchor(sectionId: string): void {
  const context = useContext(DraftWebMcpBindingContext);
  useEffect(() => {
    if (!context) return undefined;
    return context.registerStructuralAnchor(sectionId);
  }, [context, sectionId]);
}
