import { shownKinds } from './events.service';

describe('shownKinds', () => {
  it('affiche tout par défaut, dans l’ordre d’affichage', () => {
    expect(shownKinds(['motion', 'person'])).toEqual(['person', 'motion']);
  });

  it('masque un événement dont tous les types sont masqués', () => {
    expect(shownKinds(['motion'], ['motion'])).toBeNull();
  });

  it('garde un événement mixte, sans le type masqué', () => {
    expect(shownKinds(['motion', 'person'], ['motion'])).toEqual(['person']);
  });

  it('applique le filtre de la page aux seuls types affichés', () => {
    expect(shownKinds(['motion', 'person'], ['motion'], 'motion')).toBeNull();
    expect(shownKinds(['motion', 'person'], ['motion'], 'person')).toEqual(['person']);
  });

  it('attend de connaître le type si la caméra est filtrée', () => {
    expect(shownKinds([])).toEqual([]);
    expect(shownKinds([], ['motion'])).toBeNull();
  });
});
