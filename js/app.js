(function(){
  "use strict";

  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var isCoarsePointer = window.matchMedia("(pointer: coarse)").matches;

  /* ---------------- theme tokens ---------------- */
  function readTokens(){
    var cs = getComputedStyle(document.documentElement);
    function hex(name, fallback){
      var v = cs.getPropertyValue(name).trim();
      return v || fallback;
    }
    return {
      ink:    hex('--ink', '#0A1723'),
      line:   hex('--line', '#6FA8CC'),
      lineDim:hex('--line-dim', '#2C4A63'),
      signal: hex('--signal', '#C97A3D')
    };
  }

  /* ---------------- corner ticks ---------------- */
  var CORNER_SVG = '<svg viewBox="0 0 14 14" fill="none"><path d="M1 13 L1 1 L13 1" stroke="currentColor" stroke-width="1"/></svg>';
  document.querySelectorAll('[data-corner]').forEach(function(el){
    el.innerHTML = CORNER_SVG;
    el.style.color = 'var(--line-dim)';
  });

  /* ================================================================
     THREE.JS — hero / ambient current field
     A tilted wireframe plane (data flow / Bosphorus current) plus a
     drifting particle field, rendered on a single fixed full-viewport
     canvas that sits behind every sheet.
     ================================================================ */
  var bgCanvas = document.getElementById('bg-canvas');
  var threeReady = (typeof THREE !== 'undefined') && bgCanvas && window.WebGLRenderingContext;

  if (threeReady) {
    try {
      var tokens = readTokens();

      var renderer = new THREE.WebGLRenderer({ canvas: bgCanvas, alpha: true, antialias: true, powerPreference: 'low-power' });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
      renderer.setSize(window.innerWidth, window.innerHeight);
      renderer.setClearColor(0x000000, 0); /* transparent clear so the page's own theme color shows through */

      var scene = new THREE.Scene();
      var camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.1, 60);
      camera.position.set(0, 2.6, 7.2);
      camera.lookAt(0, -0.4, 0);

      scene.fog = new THREE.Fog(new THREE.Color(tokens.ink).getHex(), 4, 13);

      /* --- flow-field wireframe plane --- */
      var W = 26, H = 20, SEG_X = 68, SEG_Y = 46;
      var planeGeo = new THREE.PlaneGeometry(W, H, SEG_X, SEG_Y);
      planeGeo.rotateX(-Math.PI / 2.35);
      planeGeo.translate(0, -1.6, -2.4);
      var basePos = planeGeo.attributes.position.array.slice();

      var planeMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(tokens.line),
        wireframe: true,
        transparent: true,
        opacity: 0.22
      });
      var flowMesh = new THREE.Mesh(planeGeo, planeMat);
      scene.add(flowMesh);

      /* smooth pseudo-noise: layered sines, cheap + good enough for a current */
      function noise(x, y, t){
        return (
          Math.sin(x * 0.35 + t * 0.6) * 0.5 +
          Math.sin(y * 0.5 - t * 0.4) * 0.35 +
          Math.sin((x + y) * 0.22 + t * 0.9) * 0.4 +
          Math.sin(x * 0.12 - y * 0.18 + t * 0.25) * 0.6
        );
      }

      function updateFlow(t){
        var pos = planeGeo.attributes.position;
        var arr = pos.array;
        for (var i = 0; i < arr.length; i += 3) {
          var bx = basePos[i], by = basePos[i+1], bz = basePos[i+2];
          arr[i+1] = by + noise(bx, bz, t) * 0.55;
        }
        pos.needsUpdate = true;
      }

      /* --- drifting particle field (data packets) --- */
      var PCOUNT = 480;
      var pGeo = new THREE.BufferGeometry();
      var positions = new Float32Array(PCOUNT * 3);
      var speeds = new Float32Array(PCOUNT);
      var colorMix = new Float32Array(PCOUNT);
      for (var p = 0; p < PCOUNT; p++) {
        positions[p*3]   = (Math.random() - 0.5) * W;
        positions[p*3+1] = Math.random() * 3.2 - 1.4;
        positions[p*3+2] = (Math.random() - 0.5) * H - 2.4;
        speeds[p] = 0.35 + Math.random() * 0.9;
        colorMix[p] = Math.random();
      }
      pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

      /* soft circular sprite generated on a canvas, no external texture */
      function makeDotTexture(){
        var c = document.createElement('canvas');
        c.width = c.height = 64;
        var ctx = c.getContext('2d');
        var g = ctx.createRadialGradient(32,32,0,32,32,32);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(0.4, 'rgba(255,255,255,0.55)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0,0,64,64);
        var tex = new THREE.CanvasTexture(c);
        return tex;
      }
      var dotTexture = makeDotTexture();
      var lineColor = new THREE.Color(tokens.line);
      var signalColor = new THREE.Color(tokens.signal);

      var pMat = new THREE.PointsMaterial({
        size: 0.09,
        map: dotTexture,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        color: lineColor
      });
      var points = new THREE.Points(pGeo, pMat);
      scene.add(points);

      /* second, sparser amber layer for warmth */
      var pMat2 = pMat.clone();
      pMat2.color = signalColor;
      pMat2.size = 0.11;
      pMat2.opacity = 0.55;
      var pGeo2 = pGeo.clone();
      var points2 = new THREE.Points(pGeo2, pMat2);
      scene.add(points2);

      function driftParticles(geo, dt, speedMul){
        var arr = geo.attributes.position.array;
        for (var i = 0; i < PCOUNT; i++) {
          var idx = i * 3;
          arr[idx] += speeds[i] * dt * speedMul;
          if (arr[idx] > W/2) {
            arr[idx] = -W/2;
            arr[idx+1] = Math.random() * 3.2 - 1.4;
          }
        }
        geo.attributes.position.needsUpdate = true;
      }

      /* --- mouse parallax --- */
      var mouseX = 0, mouseY = 0, targetRotX = 0, targetRotY = 0;
      if (!isCoarsePointer) {
        window.addEventListener('mousemove', function(e){
          mouseX = (e.clientX / window.innerWidth) - 0.5;
          mouseY = (e.clientY / window.innerHeight) - 0.5;
        }, { passive: true });
      }

      /* --- scroll influence --- */
      var scrollFrac = 0;
      function updateScrollFrac(){
        var h = document.documentElement.scrollHeight - window.innerHeight;
        scrollFrac = h > 0 ? Math.min(1, Math.max(0, window.scrollY / h)) : 0;
      }
      window.addEventListener('scroll', updateScrollFrac, { passive: true });
      updateScrollFrac();

      /* --- resize --- */
      function onResize(){
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
      }
      window.addEventListener('resize', onResize);

      /* --- render loop --- */
      var clock = new THREE.Clock();
      function tick(){
        var t = clock.getElapsedTime();
        var dt = clock.getDelta();

        updateFlow(t * 0.6 + scrollFrac * 2.0);
        driftParticles(pGeo, dt, 1 + scrollFrac * 1.6);
        driftParticles(pGeo2, dt, 0.7 + scrollFrac * 1.2);

        targetRotX += (mouseY * 0.12 - targetRotX) * 0.03;
        targetRotY += (mouseX * 0.16 - targetRotY) * 0.03;
        camera.position.x += (targetRotY * 2.2 - camera.position.x) * 0.04;
        camera.position.y += (2.6 - targetRotX * 2.2 - camera.position.y) * 0.04;
        camera.position.z = 7.2 - scrollFrac * 1.3;
        camera.lookAt(0, -0.4 - scrollFrac * 0.6, 0);

        renderer.render(scene, camera);
        requestAnimationFrame(tick);
      }

      if (reduceMotion) {
        updateFlow(0.4);
        renderer.render(scene, camera);
      } else {
        requestAnimationFrame(tick);
      }

      /* --- react to theme changes (data-theme toggle or OS preference) --- */
      function refreshTheme(){
        var t = readTokens();
        planeMat.color.set(t.line);
        scene.fog.color.set(t.ink);
        pMat.color.set(t.line);
        pMat2.color.set(t.signal);
      }
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', refreshTheme);
      new MutationObserver(refreshTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

      /* fade the ambient veil in once the hero has scrolled by */
      var bgGap = document.getElementById('bg-gap');
      if (bgGap && window.gsap && window.ScrollTrigger) {
        gsap.set(bgGap, { opacity: 0 });
        ScrollTrigger.create({
          trigger: '#index',
          start: 'bottom 90%',
          end: 'bottom top',
          onEnter: function(){ gsap.to(bgGap, { opacity: 0.72, duration: 1.1, ease: 'power2.out' }); },
          onLeaveBack: function(){ gsap.to(bgGap, { opacity: 0, duration: 0.8, ease: 'power2.out' }); }
        });
      }

    } catch (err) {
      console.warn('WebGL scene unavailable, falling back to static background.', err);
      if (bgCanvas) bgCanvas.style.display = 'none';
    }
  } else if (bgCanvas) {
    bgCanvas.style.display = 'none';
  }

  /* ================================================================
     GSAP — entrance + scroll storytelling
     ================================================================ */
  if (window.gsap) {
    if (window.ScrollTrigger) gsap.registerPlugin(ScrollTrigger);

    /* hero entrance */
    var heroTl = gsap.timeline({ defaults: { ease: 'power3.out' } });
    heroTl
      .set('.nav', { y: -20, opacity: 0 })
      .set('.hero-line i', { yPercent: 110 })
      .to('.nav', { y: 0, opacity: 1, duration: 0.7 }, 0.1)
      .to('.hero-line i', { yPercent: 0, duration: 1.05, stagger: 0.09 }, 0.15)
      .to('[data-reveal="hero"]', { opacity: 1, y: 0, duration: 0.8, stagger: 0.12 }, 0.55);

    /* generic sheet reveals */
    gsap.utils.toArray('.reveal:not([data-reveal="hero"])').forEach(function(el){
      gsap.to(el, {
        opacity: 1, y: 0, duration: 0.9, ease: 'power2.out',
        scrollTrigger: { trigger: el, start: 'top 88%', once: true }
      });
    });

    /* corner ticks draw in per sheet */
    gsap.utils.toArray('.sheet').forEach(function(sheet){
      var corners = sheet.querySelectorAll('[data-corner]');
      if (!corners.length) return;
      gsap.to(corners, {
        opacity: 1, scale: 1, duration: 0.5, ease: 'back.out(2)', stagger: 0.06,
        scrollTrigger: { trigger: sheet, start: 'top 80%', once: true }
      });
    });

    /* role note callouts stagger, tied to the parent role card */
    gsap.utils.toArray('.role').forEach(function(role){
      var notes = role.querySelectorAll('.role__note');
      gsap.set(notes, { opacity: 0, y: 14 });
      gsap.to(notes, {
        opacity: 1, y: 0, duration: 0.6, stagger: 0.045, ease: 'power2.out',
        scrollTrigger: { trigger: role, start: 'top 70%', once: true }
      });
    });

    /* pipeline connecting rail draws in with scroll scrub */
    gsap.utils.toArray('.role').forEach(function(role){
      gsap.fromTo(role, { '--rail': '0%' }, {
        '--rail': '100%', ease: 'none',
        scrollTrigger: { trigger: role, start: 'top 75%', end: 'bottom 60%', scrub: 0.6 }
      });
    });

    /* skill gauges fill on enter */
    gsap.utils.toArray('.gauge__fill').forEach(function(fill){
      var level = fill.getAttribute('data-level') + '%';
      gsap.to(fill, {
        width: level, duration: 1.1, ease: 'power2.out',
        scrollTrigger: { trigger: fill, start: 'top 90%', once: true }
      });
    });

    /* active nav link tracking */
    var navLinks = document.querySelectorAll('.nav__links a');
    gsap.utils.toArray('.sheet[id]').forEach(function(sheet){
      ScrollTrigger.create({
        trigger: sheet, start: 'top 45%', end: 'bottom 45%',
        onToggle: function(self){
          if (!self.isActive) return;
          navLinks.forEach(function(a){
            a.style.color = (a.getAttribute('href') === '#' + sheet.id) ? 'var(--signal)' : '';
          });
        }
      });
    });
  }

})();
