// Para o relógio do servidor num instante fixo, para as imagens não mudarem
// a cada execução. Carregado com `node --import`, só pelo roteiro de telas.
const FIXO = Date.parse(process.env.RELOGIO);
const Real = Date;
globalThis.Date = class extends Real {
  constructor(...args) {
    if (args.length) super(...args);
    else super(FIXO);
  }
  static now() {
    return FIXO;
  }
};
