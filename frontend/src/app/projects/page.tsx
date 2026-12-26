"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FolderKanban, FolderOpen, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge, Button, Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { api } from "@/lib/api";
import { formatRelativeDate, languageLabel } from "@/lib/utils";
import type { LanguageCode } from "@/types/api";

export default function ProjectsPage() {
  const qc = useQueryClient();
  const projectsQ = useQuery({ queryKey: ["projects"], queryFn: api.getProjects });

  const [title, setTitle] = useState("");
  const [language, setLanguage] = useState<LanguageCode>("hi");
  const [script, setScript] = useState("");

  const createMut = useMutation({
    mutationFn: () =>
      api.createProject({
        title: title.trim() || "Untitled Project",
        original_script: script,
        language,
        status: "draft",
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["projects"] });
      setTitle("");
      setScript("");
    },
  });

  const deleteMut = useMutation({
    mutationFn: api.deleteProject,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["projects"] }),
  });

  const projects = projectsQ.data ?? [];

  return (
    <div>
      <PageHeader
        title="My"
        accentWord="Projects"
        description="Save scripts and narration metadata locally in SQLite across restarts."
      />

      <Card className="p-6 mb-8 bg-[#F7F8FC]">
        <form
          className="grid grid-cols-1 md:grid-cols-[1fr_170px_auto] gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim()) return;
            createMut.mutate();
          }}
        >
          <input
            type="text"
            placeholder="New project title..."
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            className="h-10 rounded-none border border-black/25 bg-[#FFFFFF] px-3 text-sm text-[#000000] focus:border-[#3B5BFF] focus:outline-none"
          />
          <select
            aria-label="Project language"
            value={language}
            onChange={(e) => setLanguage(e.target.value as LanguageCode)}
            className="h-10 rounded-none border border-black/25 bg-[#FFFFFF] px-3 text-sm text-[#000000]"
          >
            <option value="hi">Hindi</option>
            <option value="hinglish">Hinglish</option>
            <option value="en">English</option>
          </select>
          <Button type="submit" variant="primary" size="md" disabled={createMut.isPending}>
            <Plus className="h-4 w-4" /> Create
          </Button>
          <textarea
            placeholder="Optional starting script..."
            value={script}
            onChange={(e) => setScript(e.target.value)}
            rows={2}
            className="md:col-span-3 rounded-[0.5rem] border border-black/20 bg-[#FFFFFF] p-3 text-sm text-[#000000] placeholder:text-[#666666] focus:border-[#3B5BFF] focus:outline-none"
          />
        </form>
      </Card>

      {projects.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="h-8 w-8" />}
          title="No projects saved yet"
          description="Create a project above or save a draft from the Text to Speech workspace."
          action={
            <Link href="/tts">
              <Button variant="primary" size="sm">Open Text to Speech</Button>
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {projects.map((p) => (
            <Card key={p.id} className="p-5 flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-medium text-[#000000] truncate">{p.title}</h2>
                  <p className="text-[11px] text-[#666666] mt-0.5">
                    Updated {formatRelativeDate(p.updated_at)}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Badge tone="neutral">{languageLabel(p.language)}</Badge>
                  <Badge tone="blue">{p.generation_count} gen</Badge>
                </div>
              </div>

              <p className="text-xs text-[#666666] line-clamp-3 min-h-[3rem] leading-relaxed">
                {p.original_script || "Empty script draft."}
              </p>

              <div className="flex items-center justify-between pt-3 border-t border-black/10">
                <Link href={`/tts?projectId=${encodeURIComponent(p.id)}`}>
                  <Button variant="secondary" size="sm">
                    <FolderOpen className="h-3.5 w-3.5" /> Open in Studio
                  </Button>
                </Link>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Delete ${p.title}`}
                  onClick={() => deleteMut.mutate(p.id)}
                >
                  <Trash2 className="h-3.5 w-3.5 text-[#B91C1C]" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
