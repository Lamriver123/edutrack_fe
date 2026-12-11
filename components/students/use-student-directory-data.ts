"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { schoolApi } from "@/lib/api/school";
import type { Student, StudentListFilters } from "@/types/school";

const PAGE_SIZE = 50;

type DirectoryState = {
  queryKey: string;
  students: Student[];
  hasMore: boolean;
  isLoading: boolean;
  isLoadingMore: boolean;
};

export function useStudentDirectoryData(
  { gradeLevel, search, sortBy, sortOrder, status }: StudentListFilters,
  onError: (error: unknown) => void,
  onReset: () => void,
) {
  const queryKey = JSON.stringify([
    gradeLevel,
    search,
    sortBy,
    sortOrder,
    status,
  ]);
  const [state, setState] = useState<DirectoryState>({
    queryKey: "",
    students: [],
    hasMore: false,
    isLoading: true,
    isLoadingMore: false,
  });
  const revision = useRef(0);
  const nextOffset = useRef(0);
  const moreRequest = useRef<symbol | null>(null);
  const callbacks = useRef({ onError, onReset });

  useEffect(() => {
    callbacks.current = { onError, onReset };
  }, [onError, onReset]);

  const fetchPage = useCallback(
    (offset: number) =>
      schoolApi.listStudents({
        gradeLevel,
        search,
        sortBy,
        sortOrder,
        status,
        // One extra row determines whether another page exists without a count query.
        limit: String(PAGE_SIZE + 1),
        offset: String(offset),
      }),
    [gradeLevel, search, sortBy, sortOrder, status],
  );

  const reloadStudents = useCallback(async () => {
    const requestRevision = ++revision.current;
    moreRequest.current = null;
    setState((current) => ({
      ...current,
      isLoading: true,
      isLoadingMore: false,
    }));
    try {
      const results = await fetchPage(0);
      if (requestRevision !== revision.current) return;
      const students = results.slice(0, PAGE_SIZE);
      nextOffset.current = students.length;
      callbacks.current.onReset();
      setState({
        queryKey,
        students,
        hasMore: results.length > PAGE_SIZE,
        isLoading: false,
        isLoadingMore: false,
      });
    } catch (error) {
      if (requestRevision !== revision.current) return;
      setState({
        queryKey,
        students: [],
        hasMore: false,
        isLoading: false,
        isLoadingMore: false,
      });
      callbacks.current.onError(error);
    }
  }, [fetchPage, queryKey]);

  useEffect(() => {
    const timer = window.setTimeout(() => void reloadStudents(), 250);
    return () => {
      window.clearTimeout(timer);
      revision.current += 1;
      moreRequest.current = null;
    };
  }, [reloadStudents]);

  const loadMoreStudents = useCallback(async () => {
    if (
      state.queryKey !== queryKey ||
      state.isLoading ||
      !state.hasMore ||
      moreRequest.current
    )
      return;
    const request = Symbol();
    moreRequest.current = request;
    const requestRevision = revision.current;
    const offset = nextOffset.current;
    setState((current) => ({ ...current, isLoadingMore: true }));
    try {
      const results = await fetchPage(offset);
      if (requestRevision !== revision.current) return;
      const page = results.slice(0, PAGE_SIZE);
      nextOffset.current = offset + page.length;
      setState((current) => {
        const existingIds = new Set(
          current.students.map((student) => student.id),
        );
        return {
          ...current,
          students: [
            ...current.students,
            ...page.filter((student) => !existingIds.has(student.id)),
          ],
          hasMore: results.length > PAGE_SIZE,
        };
      });
    } catch (error) {
      if (requestRevision === revision.current)
        callbacks.current.onError(error);
    } finally {
      if (moreRequest.current === request) moreRequest.current = null;
      if (requestRevision === revision.current)
        setState((current) => ({ ...current, isLoadingMore: false }));
    }
  }, [fetchPage, queryKey, state.hasMore, state.isLoading, state.queryKey]);

  return {
    students: state.students,
    isLoading: state.isLoading || state.queryKey !== queryKey,
    isLoadingMore: state.isLoadingMore,
    hasMore: state.hasMore && state.queryKey === queryKey,
    loadMoreStudents,
    reloadStudents,
  };
}
