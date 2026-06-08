import type { Plugin, PluggableList } from 'unified';
import type { Root } from 'mdast';
import remarkBreaks from 'remark-breaks';
import ReactMarkdown from 'react-markdown';
import React from 'react';

function remarkCharacterLinks(): Plugin<[], Root, Root> {
  return () => (tree: Root) => {
    console.log(tree.children);
  };
}

const remarkPlugins: PluggableList = [remarkBreaks];
remarkPlugins.push(remarkCharacterLinks());

export function Test() {
  return <ReactMarkdown remarkPlugins={remarkPlugins}>hello</ReactMarkdown>;
}
