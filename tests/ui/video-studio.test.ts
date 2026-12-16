import { describe, expect, it } from "vitest";
import { isPlayableVideoUrl, isVideoType, withVideoGuidance } from "@/lib/marketing/video";

describe("real marketing video work", () => {
  it("recognises video types without treating unrelated words as videos", () => {
    expect(isVideoType("Videos")).toBe(true);
    expect(isVideoType("Video production")).toBe(true);
    expect(isVideoType("Social")).toBe(false);
    expect(isVideoType("Videography")).toBe(false);
  });

  it("preserves the requested video and includes actual generation and delivery instructions", () => {
    const task = withVideoGuidance("Make a launch video for Zedu", "Use brand colours and captions.");
    expect(task).toContain("Make a launch video for Zedu");
    expect(task).toContain("Use brand colours and captions.");
    expect(task).toContain("POST /api/v1/videos");
    expect(task).toContain("playable MP4 or WebM");
    expect(task).toContain("before spending");
  });

  it("uses baseline instructions when the project has no guidelines", () => {
    const task = withVideoGuidance("Create a product video", null);
    expect(task).toContain("Video generation and delivery");
    expect(task).not.toContain("Project video guidelines");
  });

  it.each(["https://cdn.example.com/video.mp4", "https://cdn.example.com/VIDEO.WEBM?download=1", "https://cdn.example.com/final.mov"])("allows a direct video file: %s", (url) => {
    expect(isPlayableVideoUrl(url)).toBe(true);
  });

  it.each([null, "javascript:alert(1)", "http://example.com/video.mp4", "https://example.com/watch?v=video.mp4", "https://secret@example.com/video.mp4", "https://example.com/image.png"])("does not preview an unsafe or non-video address: %s", (url) => {
    expect(isPlayableVideoUrl(url)).toBe(false);
  });
});
