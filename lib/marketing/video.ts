/** Video assets and the agent handover shared by the Marketing request and studio. */
export function isVideoType(name: string | null | undefined): boolean {
  return /\bvideos?\b/i.test(name ?? "");
}

export const VIDEO_GUIDELINES_MAX = 3000;
export const VIDEO_PROMPT_MAX = 5000;
export const VIDEO_RATIOS = ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"] as const;
export const VIDEO_DURATIONS = [5, 8, 10, 15, 30] as const;

/** This is a task for the agent to execute, not a model call made by Ziki. */
export const VIDEO_AGENT_GUIDANCE = `**Video generation and delivery (when this task calls for generating or revising a video)**
- Read the project brief, the ticket and the brand/reference material first. Use only factual product claims and media you have permission to use.
- Choose a real video generator available to you. Prefer the least expensive model that meets the brief: check current pricing and supported duration, aspect ratio, resolution and audio. OpenRouter supports asynchronous video generation (https://openrouter.ai/docs/api/api-reference/video-generation/create-videos); affordable candidates include Grok Imagine Video Lite and Seedance Mini. Use GET /api/v1/videos/models to check the current slug and supported parameters; submit a prompt with POST /api/v1/videos, then poll the returned polling URL until the video is ready. Download the finished video before the provider URL expires. Direct providers are alternatives when they meet the brief better. Do not use a simulated output or report a storyboard as the video.
- Use only credentials already configured in your own environment. Do not ask the requester to put a provider key in this ticket. Confirm any paid generation is within the explicitly authorised budget; if access or budget is missing, ask the requester before spending. Submit generation once and poll its job until it succeeds or fails. Save the job ID privately so a transport failure does not submit another paid generation. Report failures or blocked work honestly on the task.
- Check the actual finished video for playback, duration, framing, content, audio if requested and brand accuracy. For longer requests, generate and edit clips together if necessary. Export a playable MP4 or WebM. Deliver the finished file through the existing marketing delivery with attachmentIds/files (25 MB per video, 30 MB per call), or use a stable HTTPS direct video file in deliverableUrls. Include the provider/model, actual cost if known, and checks in the delivery description. Do not deliver a temporary provider job or expiring URL as finished work. Do not publish externally unless requested.`;

export function withVideoGuidance(description: string, guidelines: string | null | undefined): string {
  return `${description.trim()}\n\n${VIDEO_AGENT_GUIDANCE}${guidelines?.trim() ? `\n\n**Project video guidelines**\n${guidelines.trim()}` : ""}`;
}

/** Only direct HTTPS video links are previewed. Ordinary page links remain links. */
export function isPlayableVideoUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && /\.(mp4|webm|mov|m4v)$/i.test(url.pathname);
  } catch {
    return false;
  }
}

export type VideoOutput = { key: string; url: string; name: string; taskHref: string | null; status: string };
