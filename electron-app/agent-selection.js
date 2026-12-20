function prioritizeSelectedModel(models, selection) {
  if (!selection || !models.includes(selection.model)) return [...models];
  return [selection.model, ...models.filter((model) => model !== selection.model)];
}

function prioritizeSelectedProvider(providers, selection) {
  if (!selection || !providers.includes(selection.provider)) return [...providers];
  return [selection.provider, ...providers.filter((provider) => provider !== selection.provider)];
}

module.exports = {
  prioritizeSelectedModel,
  prioritizeSelectedProvider,
};
