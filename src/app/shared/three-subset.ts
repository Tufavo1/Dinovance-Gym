/**
 * Solo lo que usa el maniquí 3D. Se importa bajo demanda (`import('./three-subset')`) para que three.js
 * quede en su propio fragmento, sin las clases que nadie usa, y no pese al abrir la app.
 */
export {
  CapsuleGeometry,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Raycaster,
  Scene,
  SphereGeometry,
  Vector2,
  WebGLRenderer,
} from 'three';
