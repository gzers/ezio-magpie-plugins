'use strict';

// Imported SVG samples use the same configuration API and image path as user files.
module.exports = function customAppearance(id) {
  const animated = ['fixture-independent', 'fixture-filter'].includes(id);
  const complex = id === 'fixture-filter';
  const filter = `<defs><filter id="mist">
    <feTurbulence type="fractalNoise" baseFrequency=".04" numOctaves="2"/>
    <feDisplacementMap in="SourceGraphic" scale="8"/><feGaussianBlur stdDeviation="2"/>
  </filter></defs>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
    ${complex ? filter : ''}
    <circle cx="28" cy="48" r="22" fill="#7692b6" ${complex ? 'filter="url(#mist)"' : ''}>
      ${animated ? '<animate attributeName="cx" values="28;72;28" dur="6s" repeatCount="indefinite"/>' : ''}
    </circle>
  </svg>`;
  const effect = { name: `${id}.svg`, svg };
  if (id === 'fixture-managed') effect.response = { movement: 'orbit', speedWeight: 0.6, maxSpeed: 1.5 };
  const composition = id === 'fixture-frog' ? { bird: 'frog', poseBindings: { frog: {
    frequency: 'high', idleActions: ['frog', 'frog-rest', 'frog-laugh', 'frog-guard'],
  } } } : {};
  return { ...composition, id: `${id}:1`, profileId: id, name: id, revision: 1, settings: {}, tokens: {}, effect };
};
