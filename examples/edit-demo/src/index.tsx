import React from 'react';
import { Composition, Edit, editDuration, setRootComponent } from '@rendiv/core';
import intro from './edit/intro.edit.json';
import why from './edit/why.edit.json';
import { shots } from './shots';

const sections = [intro, why];

const Video: React.FC = () => <Edit data={sections} shots={shots} />;

const Root: React.FC = () => (
  <Composition id="Video" component={Video} durationInFrames={editDuration(sections)} fps={30} width={1920} height={1080} />
);

setRootComponent(Root);
