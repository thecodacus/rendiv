import React from 'react';
import { Composition, Edit, editDuration, Folder, setRootComponent } from '@rendiv/core';
import intro from './edit/intro.edit.json';
import why from './edit/why.edit.json';
import { shots } from './shots';

const sections = [intro, why];
const size = { fps: 30, width: 1920, height: 1080 };

const Video: React.FC = () => <Edit data={sections} shots={shots} />;

const Root: React.FC = () => (
  <>
    <Composition id="Video" component={Video} durationInFrames={editDuration(sections)} {...size} />
    <Folder name="Shots">
      {Object.entries(shots).map(([name, { component, durationInFrames }]) => (
        <Composition key={name} id={name} component={component} durationInFrames={typeof durationInFrames === 'function' ? durationInFrames({}) : durationInFrames} {...size} />
      ))}
    </Folder>
  </>
);

setRootComponent(Root);
