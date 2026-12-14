import { destinations } from '../app/routes';
import { ModulePlaceholder } from '../components/ModulePlaceholder';

const byId = (id: string) => destinations.find((d) => d.id === id)!;

export const MedirPage = () => (
  <ModulePlaceholder
    route={byId('medir')}
    items={[
      'Luminancia por cámara: promedio ponderado al centro y puntual tocando la imagen.',
      'EV y triángulo ISO · apertura · velocidad interactivo.',
      'Reciprocidad para exposiciones largas por película (HP5, Tri-X, Portra, CineStill…).',
      'En escritorio: webcam o foto subida con EXIF.',
    ]}
  />
);

export const SolPage = () => (
  <ModulePlaceholder
    route={byId('sol')}
    items={[
      'Posición solar por fecha, hora y coordenadas.',
      'Amanecer, hora dorada, cenit, hora azul y atardecer.',
      'Dirección y largo de la sombra en tiempo real con la brújula del teléfono.',
      'Sin magnetómetro: ubicación y orientación manuales.',
    ]}
  />
);

export const RevelarPage = () => (
  <ModulePlaceholder
    route={byId('revelar')}
    items={[
      'Etapas: prelavado, revelador, paro, fijador, lavado, humectante.',
      'Recordatorios de agitación con sonido y vibración.',
      'Compensación por temperatura y por agotamiento del revelador.',
      'Pensado para usarse en modo safelight.',
    ]}
  />
);

export const QuimicaPage = () => (
  <ModulePlaceholder
    route={byId('quimica')}
    items={[
      'Diluciones exactas (Rodinal 1+25/1+50/1+100, D-76 1+1, XTOL) por volumen de tanque.',
      'Recetario escalable: Caffenol, MQ, fijadores, viradores, cianotipia, colodión.',
      'Orden de disolución y notas de seguridad.',
    ]}
  />
);
