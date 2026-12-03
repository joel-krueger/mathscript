import { parseLessonBody } from '@mathscript/curriculum';
import { formatAnswer, getGenerator } from '@mathscript/generators';
import { deriveSeed, type LessonBlock, type PromptPartJson } from '@mathscript/shared';

// T10.2: turns a stored lesson into blocks for the web app. Worked examples are generated from
// the skill's own generator: example n (in file order, from 0) uses deriveSeed(exampleSeed, n),
// so a lesson shows the same examples every time and they look like the practice problems.

export function renderLesson(
  lesson: { contentMd: string; exampleSeed: number },
  generatorKey: string | null,
): LessonBlock[] {
  const generator = generatorKey ? getGenerator(generatorKey) : undefined;
  let n = 0;
  const blocks: LessonBlock[] = [];
  // The catalog checker has already rejected bad lessons; anything odd here is skipped quietly.
  for (const block of parseLessonBody(lesson.contentMd)) {
    if (block.type !== 'example') {
      blocks.push(block as LessonBlock);
      continue;
    }
    const seed = deriveSeed(lesson.exampleSeed, n++);
    if (!generator) continue;
    const problem = generator.generate({ seed, difficulty: block.difficulty });
    blocks.push({
      type: 'example',
      difficulty: block.difficulty,
      prompt: problem.prompt as PromptPartJson[],
      answer: formatAnswer(problem.answer),
      steps: (problem.explanation ?? []) as PromptPartJson[],
    });
  }
  return blocks;
}
