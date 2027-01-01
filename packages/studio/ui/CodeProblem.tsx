import React, { useEffect, useState } from 'react';

interface ViteError {
  err: { message: string; id?: string; loc?: { file?: string; line: number } };
}
interface Hot {
  on: (event: string, callback: (data: ViteError) => void) => void;
  off: (event: string, callback: (data: ViteError) => void) => void;
}

/** Says when a file has a mistake. The picture stays as it was before. Takes the place of Vite's own page-filling message. */
export const CodeProblem: React.FC = () => {
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    const hot = (import.meta as unknown as { hot?: Hot }).hot;
    if (!hot) return;
    const onError = ({ err }: ViteError) => {
      const file = (err.loc?.file ?? err.id)?.split('?')[0].split('/').pop();
      const message = err.message.replace(/\x1b\[[\d;]*m/g, '').split('\n')[0].replace(/^.*?\.[jt]sx?: /, '');
      setProblem(`${file ? `${file}${err.loc ? `, line ${err.loc.line}` : ''}: ` : ''}${message}`);
    };
    const onUpdate = () => setProblem(null);
    hot.on('vite:error', onError);
    hot.on('vite:beforeUpdate', onUpdate);
    return () => {
      hot.off('vite:error', onError);
      hot.off('vite:beforeUpdate', onUpdate);
    };
  }, []);
  return problem && <div className="er-message" role="alert">{problem}</div>;
};
