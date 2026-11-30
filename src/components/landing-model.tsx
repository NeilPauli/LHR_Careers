"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

const ModelViewer = dynamic(() => import("./model-viewer"), { ssr: false });

// The sample profile's 3D model, in the same viewer Partners use. three.js and the mesh load only
// as the section comes near, so the landing page's first screen never pays for them.
export function LandingModel({ url, title }: { url: string; title: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: "400px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={host} className="l-model">
      {near ? (
        <ModelViewer url={url} title={title} zoom={false} />
      ) : (
        <div className="model-viewer">
          <div className="model-canvas" />
          <div className="model-status">3D model</div>
          <noscript>
            <p className="field-hint">Turn on JavaScript to rotate this model.</p>
          </noscript>
        </div>
      )}
    </div>
  );
}
