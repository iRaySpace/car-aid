/** Keeps the last answer, for work that takes a while and is asked for again with every picture. */
export function remember<Q extends readonly unknown[], A>(work: (...question: Q) => A): (...question: Q) => A {
  let last: { question: Q; answer: A } | undefined;
  return (...question) => {
    if (!last?.question.every((part, i) => part === question[i])) last = { question, answer: work(...question) };
    return last.answer;
  };
}
