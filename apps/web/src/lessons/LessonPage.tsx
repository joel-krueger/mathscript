import { Link, useParams } from 'react-router';
import { Card, LoadError, Loading } from '../components/ui';
import { isNoLesson, useLesson } from './api';
import { LessonView } from './LessonView';

/** T10.2: an adult's preview of a skill's lesson, from the skill catalog. */
export function LessonPage() {
  const { skillId = '' } = useParams();
  const query = useLesson(skillId);
  return (
    <div className="space-y-4">
      <Link to="/skills" className="font-semibold text-indigo-600 hover:underline">
        ← Skill catalog
      </Link>
      {query.isPending ? (
        <Loading />
      ) : query.error ? (
        isNoLesson(query.error) ? (
          <Card>
            <p className="text-slate-700">This skill doesn’t have a lesson yet.</p>
          </Card>
        ) : (
          <LoadError error={query.error} retry={() => query.refetch()} />
        )
      ) : (
        <Card>
          <p className="mb-2 text-sm font-semibold text-slate-500">
            Lesson for {query.data.lesson.skill.name} · version {query.data.lesson.version}
          </p>
          <LessonView lesson={query.data.lesson} titleId="lesson-title" />
        </Card>
      )}
    </div>
  );
}
