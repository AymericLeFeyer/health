// Silhouette humaine holographique en 3D (filaire), qui tourne lentement. Construite à partir de formes simples.
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useTheme } from 'vibe-design';

type Vec = [number, number, number];
type Part = { geo: THREE.BufferGeometry; pos: Vec; rot?: Vec; scale?: Vec; zone: string };

/** Point du corps (ou du socle, `fixed`) dont la position à l'écran est envoyée à chaque image. */
export type Anchor = { at: Vec; fixed?: boolean };
export type Projected = { x: number; y: number; front: boolean };


function bodyParts(): Part[] {
  const cap = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 4, 10);
  const parts: Part[] = [
    { geo: new THREE.SphereGeometry(0.105, 14, 10), pos: [0, 1.66, 0], scale: [0.9, 1.08, 1], zone: 'head' },
    { geo: cap(0.045, 0.07), pos: [0, 1.52, 0], zone: 'head' },
    { geo: cap(0.165, 0.3), pos: [0, 1.25, 0], scale: [1.2, 1, 0.62], zone: 'chest' },
    { geo: cap(0.15, 0.08), pos: [0, 0.97, 0], scale: [1.05, 1, 0.7], zone: 'belly' },
  ];
  for (const s of [-1, 1]) {
    // la bague est à la main gauche (x > 0 : le corps fait face à la caméra)
    const hand = s > 0 ? 'hand' : 'arm';
    parts.push(
      { geo: new THREE.SphereGeometry(0.065, 10, 8), pos: [s * 0.235, 1.43, 0], zone: 'arm' },
      { geo: cap(0.048, 0.24), pos: [s * 0.265, 1.25, 0], rot: [0, 0, s * 0.12], zone: 'arm' },
      { geo: cap(0.04, 0.24), pos: [s * 0.3, 0.98, 0.02], rot: [0, 0, s * 0.06], zone: hand },
      { geo: new THREE.SphereGeometry(0.045, 8, 6), pos: [s * 0.315, 0.8, 0.03], scale: [0.7, 1.2, 1], zone: hand },
      { geo: cap(0.075, 0.34), pos: [s * 0.1, 0.66, 0], rot: [0, 0, s * -0.03], zone: 'legs' },
      { geo: cap(0.055, 0.34), pos: [s * 0.11, 0.27, 0], zone: 'legs' },
      { geo: new THREE.BoxGeometry(0.085, 0.05, 0.2, 2, 1, 3), pos: [s * 0.11, 0.035, 0.05], zone: 'feet' },
    );
  }
  return parts;
}

export default function Body3D({ color, height = 360, anchors, onFrame, active, onHover, shift }: {
  color?: string; height?: number | string;
  /** Points suivis à l'écran, et rappel à chaque image avec leurs positions (en px dans le conteneur). */
  anchors?: Record<string, Anchor>; onFrame?: (pts: Record<string, Projected>) => void;
  /** Zones à mettre en surbrillance (head, chest, belly, hand, arm, legs, feet, ou all) et leur couleur. */
  active?: { zones: string[]; color: string } | null;
  /** Zone du corps sous la souris (null hors du corps). */
  onHover?: (zone: string | null) => void;
  /** Décalage du corps à l'écran (px), pour lui faire de la place à côté d'une fenêtre ; il glisse en douceur. */
  shift?: { x: number; y: number } | null;
}) {
  const host = useRef<HTMLDivElement>(null);
  const live = useRef({ anchors, onFrame, active, onHover, shift });
  live.current = { anchors, onFrame, active, onHover, shift };
  const { theme } = useTheme();
  const light = theme === 'light';
  const hue = color ?? (light ? '#0b7fc0' : '#5fd4ff');

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
    camera.position.set(0, 1.05, 3.9);
    camera.lookAt(0, 0.9, 0);

    const col = new THREE.Color(hue);
    // sur fond clair, l'addition de lumière ne se voit pas : mélange normal
    const blend = light ? THREE.NormalBlending : THREE.AdditiveBlending;
    const body = new THREE.Group();
    const disposables: { dispose(): void }[] = [];
    const wireMat = new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: light ? 0.16 : 0.32, blending: blend, depthWrite: false });
    const fillMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: light ? 0.02 : 0.06, blending: blend, depthWrite: false, side: THREE.DoubleSide });
    const dotMat = new THREE.PointsMaterial({ color: col, size: 0.012, transparent: true, opacity: light ? 0.4 : 0.9, blending: blend, depthWrite: false });
    disposables.push(wireMat, fillMat, dotMat);

    // matériaux de surbrillance : leur couleur suit la zone survolée
    const hiWire = new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: light ? 0.55 : 0.75, blending: blend, depthWrite: false });
    const hiFill = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: light ? 0.1 : 0.16, blending: blend, depthWrite: false, side: THREE.DoubleSide });
    const hiDot = new THREE.PointsMaterial({ color: col, size: 0.018, transparent: true, opacity: 1, blending: blend, depthWrite: false });
    disposables.push(hiWire, hiFill, hiDot);
    const pieces: { zone: string; line: THREE.LineSegments; fill: THREE.Mesh; dots: THREE.Points }[] = [];

    for (const p of bodyParts()) {
      const g = p.geo;
      const wire = new THREE.WireframeGeometry(g);
      const holder = new THREE.Group();
      const piece = { zone: p.zone, line: new THREE.LineSegments(wire, wireMat), fill: new THREE.Mesh(g, fillMat), dots: new THREE.Points(g, dotMat) };
      piece.fill.userData.zone = p.zone;
      pieces.push(piece);
      holder.add(piece.line, piece.fill, piece.dots);
      holder.position.set(...p.pos);
      if (p.rot) holder.rotation.set(...p.rot);
      if (p.scale) holder.scale.set(...p.scale);
      body.add(holder);
      disposables.push(g, wire);
    }
    // la bague, à l'annulaire gauche : un anneau plein qui brille, et une zone à elle
    const ringGeo = new THREE.TorusGeometry(0.026, 0.008, 8, 28);
    const gold = new THREE.Color(getComputedStyle(el).getPropertyValue('--ring').trim() || '#f0c060');
    const ringMat = new THREE.MeshBasicMaterial({ color: gold, transparent: true, opacity: light ? 0.85 : 1, blending: blend, depthWrite: false });
    const ringHalo = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 10), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    const ring = new THREE.Mesh(ringGeo, ringMat);
    const ringHolder = new THREE.Group();
    ringHolder.position.set(0.318, 0.755, 0.035);
    ringHolder.rotation.x = Math.PI / 2;
    ringHolder.add(ring, ringHalo);
    ringHalo.userData.zone = 'ring';
    body.add(ringHolder);
    disposables.push(ringGeo, ringMat, ringHalo.geometry, ringHalo.material as THREE.Material);
    scene.add(body);

    // socle : anneaux concentriques et graduations
    const base = new THREE.Group();
    for (const [r, o] of [[0.45, 0.5], [0.62, 0.3], [0.8, 0.15]] as const) {
      const ring = new THREE.RingGeometry(r, r + 0.006, 96);
      const m = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: o, side: THREE.DoubleSide, blending: blend, depthWrite: false });
      const mesh = new THREE.Mesh(ring, m);
      mesh.rotation.x = -Math.PI / 2;
      base.add(mesh);
      disposables.push(ring, m);
    }
    const tickPts: number[] = [];
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2, r1 = 0.66, r2 = i % 6 === 0 ? 0.76 : 0.7;
      tickPts.push(Math.cos(a) * r1, 0, Math.sin(a) * r1, Math.cos(a) * r2, 0, Math.sin(a) * r2);
    }
    const tickGeo = new THREE.BufferGeometry();
    tickGeo.setAttribute('position', new THREE.Float32BufferAttribute(tickPts, 3));
    const tickMat = new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.35, blending: blend });
    base.add(new THREE.LineSegments(tickGeo, tickMat));
    disposables.push(tickGeo, tickMat);
    base.position.y = 0.005;
    scene.add(base);

    // anneau de balayage qui monte et descend
    const scanGeo = new THREE.RingGeometry(0.0, 0.42, 64);
    const scanMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.08, side: THREE.DoubleSide, blending: blend, depthWrite: false });
    const scan = new THREE.Mesh(scanGeo, scanMat);
    scan.rotation.x = -Math.PI / 2;
    const scanEdgeGeo = new THREE.RingGeometry(0.41, 0.42, 64);
    const scanEdgeMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.7, side: THREE.DoubleSide, blending: blend, depthWrite: false });
    scan.add(new THREE.Mesh(scanEdgeGeo, scanEdgeMat));
    scene.add(scan);
    disposables.push(scanGeo, scanMat, scanEdgeGeo, scanEdgeMat);

    const off = { x: 0, y: 0, dirty: false };
    const resize = () => {
      const w = el.clientWidth, h = el.clientHeight;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      off.dirty = true;
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    // survol : quelle zone du corps est sous la souris
    const ray = new THREE.Raycaster();
    const fills: THREE.Object3D[] = [ringHalo, ...pieces.map((p) => p.fill)];
    let hovered: string | null = null;
    const onMove = (e: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      const hit = ray.intersectObjects(fills, false)[0];
      let zone = (hit?.object.userData.zone as string | undefined) ?? null;
      // le bas du tronc, c'est le ventre
      if (zone === 'chest' && hit && hit.point.y < 1.1) zone = 'belly';
      if (zone !== hovered) { hovered = zone; live.current.onHover?.(zone); }
    };
    const onLeave = () => { if (hovered !== null) { hovered = null; live.current.onHover?.(null); } };
    renderer.domElement.addEventListener('pointermove', onMove);
    renderer.domElement.addEventListener('pointerleave', onLeave);

    let shown = '';
    const paint = () => {
      const a = live.current.active;
      const key = a ? `${a.zones.join(',')}|${a.color}` : '';
      if (key === shown) return;
      shown = key;
      if (a) {
        // la couleur vient d'une variable CSS : on la lit sur le conteneur
        const c = a.color.startsWith('var(') ? getComputedStyle(el).getPropertyValue(a.color.slice(4, -1)).trim() : a.color;
        for (const m of [hiWire, hiFill, hiDot]) m.color.set(c || hue);
      }
      const ringOn = !!a && (a.zones.includes('ring') || a.zones.includes('all'));
      ringMat.color.set(ringOn ? hiWire.color : gold);
      ring.scale.setScalar(ringOn ? 1.35 : 1);
      for (const p of pieces) {
        const on = !!a && (a.zones.includes('all') || a.zones.includes(p.zone));
        p.line.material = on ? hiWire : wireMat;
        p.fill.material = on ? hiFill : fillMat;
        p.dots.material = on ? hiDot : dotMat;
      }
    };
    const v = new THREE.Vector3();
    const project = () => {
      const { anchors: list, onFrame: cb } = live.current;
      if (!list || !cb) return;
      body.updateMatrixWorld();
      const w = el.clientWidth, h = el.clientHeight, out: Record<string, Projected> = {};
      for (const [k, a] of Object.entries(list)) {
        v.set(...a.at);
        if (!a.fixed) v.applyMatrix4(body.matrixWorld);
        const front = v.z > -0.02;
        v.project(camera);
        out[k] = { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, front };
      }
      cb(out);
    };

    let raf = 0, visible = true;
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
    io.observe(el);
    const t0 = performance.now();
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (!visible || document.hidden) return;
      const t = (performance.now() - t0) / 1000;
      if (!reduced) {
        // le corps reste de face ; seule une respiration lente l'anime
        body.rotation.y = 0;
        body.scale.set(1 + Math.sin(t * 1.6) * 0.004, 1, 1 + Math.sin(t * 1.6) * 0.012);
        ringMat.opacity = 0.7 + 0.3 * Math.sin(t * 3);
        base.rotation.y = -t * 0.15;
        const k = (Math.sin(t * 0.9) + 1) / 2;
        scan.position.y = 0.05 + k * 1.68;
        scan.scale.setScalar(0.7 + 0.4 * Math.sin(Math.PI * Math.min(1, scan.position.y / 1.75)));
      } else {
        scan.visible = false;
      }
      paint();
      // glissement du corps (décalage de la vue de la caméra)
      const goal = live.current.shift ?? { x: 0, y: 0 };
      const k = reduced ? 1 : 0.14;
      const nx = off.x + (goal.x - off.x) * k, ny = off.y + (goal.y - off.y) * k;
      if (Math.abs(nx - off.x) > 0.05 || Math.abs(ny - off.y) > 0.05 || off.dirty) {
        off.x = Math.abs(goal.x - nx) < 0.3 ? goal.x : nx;
        off.y = Math.abs(goal.y - ny) < 0.3 ? goal.y : ny;
        off.dirty = false;
        const w = el.clientWidth, h = el.clientHeight;
        if (off.x || off.y) camera.setViewOffset(w, h, -off.x, -off.y, w, h); else camera.clearViewOffset();
      }
      project();
      renderer.render(scene, camera);
    };
    loop();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      renderer.domElement.removeEventListener('pointermove', onMove);
      renderer.domElement.removeEventListener('pointerleave', onLeave);
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [hue, light]);

  return <div ref={host} style={{ height }} className="h-full w-full" aria-hidden />;
}
