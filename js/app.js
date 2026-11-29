
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js';

(() => {
  // Elementos HTML
  const video = document.querySelector('#video');
  const canvas = document.querySelector('#photo');
  const container = document.querySelector('#threeContainer');
  const placeholder = document.querySelector('#cameraPlaceholder');

  const status = document.querySelector('#status');
  const scaleStatus = document.querySelector('#scaleStatus');
  const pending = document.querySelector('#pending');

  const startBtn = document.querySelector('#startCamera');
  const stopBtn = document.querySelector('#stopCamera');
  const captureBtn = document.querySelector('#capture');
  const calibrateBtn = document.querySelector('#calibrate');
  const measureModeBtn = document.querySelector('#measureMode');
  const saveBtn = document.querySelector('#saveMeasure');
  const clearBtn = document.querySelector('#clearPoints');
  const exportBtn = document.querySelector('#export');
  const resetBtn = document.querySelector('#reset');

  // Herramientas Three.js
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x202020);

  const camera = new THREE.OrthographicCamera(
    -1, 1, 1, -1, 0.1, 100
  );
  camera.position.set(0, 0, 10);
  camera.lookAt(0, 0, 0);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false
  });

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(600, 450);

  container.replaceChildren(renderer.domElement);

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();

  // Estado de la aplicación
  let stream = null;
  let photoTaken = false;
  let mode = 'none';
  let points = [];
  let scale = null;
  let measures = [];

  let photoTexture = null;
  let photoPlane = null;
  let photoWidth = 0;
  let photoHeight = 0;

  const pointObjects = [];
  let measurementLine = null;

  // Mensajes
  function setStatus(message, error = false) {
    status.textContent = message;
    status.classList.toggle('error', error);
  }

  // Actualizar botones
  function updateControls() {
    calibrateBtn.disabled = !photoTaken;

    measureModeBtn.disabled = !photoTaken || scale === null;

    clearBtn.disabled = points.length === 0;

    saveBtn.disabled = !(
      photoTaken &&
      scale !== null &&
      mode === 'measure' &&
      points.length === 2
    );

    exportBtn.disabled = measures.length === 0;
  }

  // Ajustar cámara y renderizador al tamaño del contenedor
  function resizeViewer() {
    const width = container.clientWidth;
    const height = container.clientHeight;

    if (!width || !height) return;

    renderer.setSize(width, height, true);

    const aspect = width / height;

    // Mantener la proporción de la fotografía sin deformarla.
    camera.left = -aspect / 2;
    camera.right = aspect / 2;
    camera.top = 0.5;
    camera.bottom = -0.5;

    camera.updateProjectionMatrix();

    if (photoPlane) {
      fitPhoto();
    }

    renderer.render(scene, camera);
  }

  // Convertir píxeles de la fotografía a coordenadas de la escena.
  function imageToWorld(point) {
    return new THREE.Vector3(
      point.x / photoWidth - 0.5,
      0.5 - point.y / photoHeight,
      0.1
    );
  }

  // Eliminar puntos y línea anteriores
  function clearDrawing() {
    for (const object of pointObjects) {
      scene.remove(object);
      object.geometry.dispose();
      object.material.dispose();
    }

    pointObjects.length = 0;

    if (measurementLine) {
      scene.remove(measurementLine);
      measurementLine.geometry.dispose();
      measurementLine.material.dispose();
      measurementLine = null;
    }
  }

  // Ajustar la fotografía al plano de visualización
  function fitPhoto() {
    if (!photoPlane || !photoWidth || !photoHeight) return;

    const viewAspect =
      (container.clientWidth || 600) /
      (container.clientHeight || 450);

    const imageAspect = photoWidth / photoHeight;

    let width;
    let height;

    if (imageAspect > viewAspect) {
      width = viewAspect;
      height = viewAspect / imageAspect;
    } else {
      height = 1;
      width = imageAspect;
    }

    photoPlane.geometry.dispose();
    photoPlane.geometry = new THREE.PlaneGeometry(width, height);

    renderer.render(scene, camera);
  }

  // Dibujar los puntos y la línea sobre la fotografía (En donde se llama esta funcion)
  function drawPoints() {
    clearDrawing();

    if (!photoTaken || !photoPlane) {
      renderer.render(scene, camera);
      return;
    }

    points.forEach((point, index) => {
      const color = index % 2 === 0 ? 0xff3b30 : 0x00c7a5;

      const marker = new THREE.Mesh(
        new THREE.CircleGeometry(0.012, 24),
        new THREE.MeshBasicMaterial({ color })
      );

      marker.position.copy(imageToWorld(point));
      marker.position.z = 0.2;

      scene.add(marker);
      pointObjects.push(marker);
    });

    if (points.length === 2) {
      const geometry = new THREE.BufferGeometry().setFromPoints([
        imageToWorld(points[0]),
        imageToWorld(points[1])
      ]);

      measurementLine = new THREE.Line(
        geometry,
        new THREE.LineBasicMaterial({
          color: 0xffcc00,
          linewidth: 2
        })
      );

      measurementLine.position.z = 0.15;
      scene.add(measurementLine);
    }

    renderer.render(scene, camera);
  }

  // Cargar una fotografía en Three.js
  function showPhoto(image) {
    photoWidth = image.naturalWidth || image.width;
    photoHeight = image.naturalHeight || image.height;

    if (photoTexture) {
      photoTexture.dispose();
    }

    photoTexture = new THREE.Texture(image);
    photoTexture.colorSpace = THREE.SRGBColorSpace;
    photoTexture.needsUpdate = true;

    if (photoPlane) {
      scene.remove(photoPlane);
      photoPlane.geometry.dispose();
      photoPlane.material.dispose();
    }

    photoPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        map: photoTexture,
        side: THREE.DoubleSide
      })
    );

    photoPlane.position.z = 0;
    scene.add(photoPlane);

    fitPhoto();
    drawPoints();
  }

  // Activar cámara
  startBtn.addEventListener('click', async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus(
        'La cámara requiere HTTPS o localhost y un navegador compatible.',
        true
      );
      return;
    }

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' }
        },
        audio: false
      });

      video.srcObject = stream;
      video.classList.remove('hidden');
      container.style.display = 'none';
      canvas.hidden = true;
      placeholder.classList.add('hidden');

      await video.play();

      startBtn.disabled = true;
      stopBtn.disabled = false;
      captureBtn.disabled = false;

      setStatus('Cámara activa. Encuadra el vano y toma una foto.');
    } catch (error) {
      setStatus(
        error.name === 'NotAllowedError'
          ? 'Permiso denegado. Autoriza el uso de la cámara.'
          : 'No se pudo abrir la cámara: ' + error.message,
        true
      );
    }
  });

  // Apagar cámara
  stopBtn.addEventListener('click', () => {
    if (stream) {
      stream.getTracks().forEach(track => track.stop());
    }

    stream = null;
    video.srcObject = null;

    stopBtn.disabled = true;
    startBtn.disabled = false;
    captureBtn.disabled = true;

    setStatus('Cámara apagada.');
  });

  // Capturar fotografía
  captureBtn.addEventListener('click', () => {
    if (!video.videoWidth || !video.videoHeight) {
      setStatus('Espera a que la cámara esté lista.', true);
      return;
    }

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    const ctx = canvas.getContext('2d');

    ctx.drawImage(
      video,
      0,
      0,
      canvas.width,
      canvas.height
    );

    const image = new Image();

    image.onload = () => {
      photoTaken = true;
      points = [];
      scale = null;
      mode = 'none';

      video.classList.add('hidden');
      container.style.display = 'block';
      placeholder.classList.add('hidden');

      showPhoto(image);

      scaleStatus.textContent = 'Escala aún no calibrada.';
      pending.textContent = 'Aún no hay puntos seleccionados.';

      setStatus(
        'Foto capturada. Calibra usando dos puntos de una referencia conocida.'
      );

      updateControls();
      requestAnimationFrame(() => {
        resizeViewer();
      }); 
    };

    image.onerror = () => {
      setStatus('No se pudo procesar la fotografía.', true);
    };

    image.src = canvas.toDataURL('image/jpeg', 0.92);
  });

  // Activar calibración
  calibrateBtn.addEventListener('click', () => {
    if (!photoTaken) return;

    mode = 'calibrate';
    points = [];

    drawPoints();

    pending.textContent =
      'Calibración: selecciona los dos extremos de la referencia.';

    setStatus('Selecciona los dos extremos de la referencia.');
    updateControls();
  });

  // Activar modo de medición
  measureModeBtn.addEventListener('click', () => {
    if (scale === null) return;

    mode = 'measure';
    points = [];

    drawPoints();

    pending.textContent = 'Selecciona los dos extremos del vano.';

    setStatus('Modo medición activo.');
    updateControls();
  });

  // Seleccionar puntos mediante Raycaster pasar de 2 puntos a 4 mucho mejor
  renderer.domElement.addEventListener('pointerdown', event => {
    if (!photoTaken || mode === 'none' || !photoPlane) return;

    const rect = renderer.domElement.getBoundingClientRect();

    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointer, camera);

    const intersections = raycaster.intersectObject(photoPlane);

    if (!intersections.length) return;

    const uv = intersections[0].uv;

    if (!uv) return;

    // Transformar las coordenadas UV a píxeles originales.
    const point = {
      x: uv.x * photoWidth,
      y: (1 - uv.y) * photoHeight
    };

    // Evitar seleccionar puntos fuera del área de la foto.
    if (
      point.x < 0 ||
      point.x > photoWidth ||
      point.y < 0 ||
      point.y > photoHeight
    ) {
      return;
    }

    if (points.length >= 2) {
      points = [];
    }

    points.push(point);
    drawPoints();

    if (points.length === 2) {
      const px = Math.hypot(
        points[1].x - points[0].x,
        points[1].y - points[0].y
      );

      if (px === 0) {
        setStatus('Selecciona dos puntos diferentes.', true);
        updateControls();
        return;
      }

      if (mode === 'calibrate') {
        const known = Number(
          document.querySelector('#knownLength').value
        );

        if (!Number.isFinite(known) || known <= 0) {
          setStatus('Introduce una longitud de referencia válida.', true);
          updateControls();
          return;
        }

        scale = known / px;

        scaleStatus.textContent =
          `Escala calibrada: ${scale.toFixed(4)} cm por píxel.`;

        pending.textContent =
          `Referencia seleccionada: ${px.toFixed(1)} píxeles.`;

        mode = 'none';

        setStatus('Calibración lista. Ahora pulsa "Medir vano".');
      } else if (mode === 'measure') {
        const cm = px * scale;

        pending.textContent =
          `Medida seleccionada: ${cm.toFixed(1)} cm (${px.toFixed(1)} píxeles).`;

        setStatus('Medida calculada. Puedes guardarla o borrar los puntos.');
      }
    }

    updateControls();
  });

  // Guardar medida
  saveBtn.addEventListener('click', () => {
    if (
      points.length !== 2 ||
      scale === null ||
      mode !== 'measure'
    ) {
      return;
    }

    const px = Math.hypot(
      points[1].x - points[0].x,
      points[1].y - points[0].y
    );

    const cm = px * scale;

    const name =
      document.querySelector('#measureName').value.trim() ||
      `Medida ${measures.length + 1}`;

    measures.push({ name, cm, px });

    renderMeasures();

    points = [];
    mode = 'none';

    drawPoints();

    pending.textContent =
      'Medida guardada. Pulsa "Medir vano" para registrar otra.';

    document.querySelector('#measureName').value =
      `Medida ${measures.length + 1}`;

    updateControls();
  });

  // Mostrar medidas guardadas
  function renderMeasures() {
    const list = document.querySelector('#measureList');
    list.replaceChildren();

    if (measures.length === 0) {
      const hint = document.createElement('p');
      hint.className = 'hint';
      hint.textContent = 'Tus medidas aparecerán aquí.';
      list.appendChild(hint);
      updateControls();
      return;
    }

    measures.forEach((measure, index) => {
      const div = document.createElement('div');
      div.className = 'measure';

      const left = document.createElement('div');

      const strong = document.createElement('b');
      strong.textContent = measure.name;

      const small = document.createElement('small');
      small.textContent = `${measure.px.toFixed(1)} píxeles`;

      left.append(strong, document.createElement('br'), small);

      const right = document.createElement('span');
      right.className = 'stat';
      right.textContent = `${measure.cm.toFixed(1)} cm`;

      div.append(left, right);
      list.appendChild(div);
    });

    updateControls();
  }

  // Borrar los puntos seleccionados
  clearBtn.addEventListener('click', () => {
    points = [];

    drawPoints();

    pending.textContent =
      'Puntos borrados. Selecciona nuevamente.';

    updateControls();
  });

  // Exportar medidas
  exportBtn.addEventListener('click', () => {
    const content = [
      'HerramientaCR — Registro de medidas',
      new Date().toLocaleString('es-CO'),
      '',
      ...measures.map((measure, index) =>
        `${index + 1}. ${measure.name}: ` +
        `${measure.cm.toFixed(1)} cm ` +
        `(${measure.px.toFixed(1)} px)`
      ),
      '',
      'Nota: medidas aproximadas; verificar con cinta métrica.'
    ].join('\n');

    const blob = new Blob(
      [content],
      { type: 'text/plain;charset=utf-8' }
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');

    link.href = url;
    link.download = 'medidas-vanos.txt';
    link.click();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  // Reiniciar aplicación
  resetBtn.addEventListener('click', () => {
    if (stream) {
      stream.getTracks().forEach(track => track.stop());
    }

    stream = null;
    video.srcObject = null;

    points = [];
    scale = null;
    photoTaken = false;
    mode = 'none';
    measures = [];

    clearDrawing();

    if (photoPlane) {
      scene.remove(photoPlane);
      photoPlane.geometry.dispose();
      photoPlane.material.dispose();
      photoPlane = null;
    }

    if (photoTexture) {
      photoTexture.dispose();
      photoTexture = null;
    }

    video.classList.remove('hidden');
    container.style.display = 'none';
    canvas.hidden = true;
    placeholder.classList.remove('hidden');

    startBtn.disabled = false;
    stopBtn.disabled = true;
    captureBtn.disabled = true;

    scaleStatus.textContent = 'Escala aún no calibrada.';
    pending.textContent = 'Aún no hay puntos seleccionados.';

    document.querySelector('#measureName').value = 'Ancho del vano 1';

    renderMeasures();
    resizeViewer();

    setStatus('Reiniciado. Puedes tomar una nueva foto.');
  });

  // Ajustar la visualización al cambiar el tamaño de pantalla.
  window.addEventListener('resize', resizeViewer);

  // Estado inicial
  container.style.display = 'none';
  canvas.hidden = true;

  startBtn.disabled = false;
  stopBtn.disabled = true;
  captureBtn.disabled = true;

  updateControls();
  resizeViewer();
})();
