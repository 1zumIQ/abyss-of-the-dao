import type { Plugin, PluggableList } from 'unified';
import type { Root } from 'mdast';

function remarkCharacterLinks(): Plugin<[], Root, Root> {
  return () => (tree: Root) => {
    console.log(tree.children);
  };
}

const remarkPlugins: PluggableList = [];
remarkPlugins.push(remarkCharacterLinks());
