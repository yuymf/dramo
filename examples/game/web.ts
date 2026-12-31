import { Story } from "inkjs";

type Save = { state: string; passage: string };

// Pass the text of the exported runtime JSON. Persist save() alongside the game's own state.
export function play(json: string, root: HTMLElement, saved?: Save) {
  const story = new Story(json);
  if (saved) story.state.LoadJson(saved.state);
  let passage = saved?.passage ?? story.ContinueMaximally();
  function render() {
    const text = document.createElement("p");
    text.style.whiteSpace = "pre-wrap";
    text.textContent = passage;
    root.replaceChildren(text);
    for (const choice of story.currentChoices) {
      const button = document.createElement("button");
      button.textContent = choice.text;
      button.onclick = () => {
        story.ChooseChoiceIndex(choice.index);
        passage = story.ContinueMaximally();
        render();
      };
      root.append(button);
    }
  }
  render();
  return { story, save: (): Save => ({ state: story.state.ToJson(), passage }) };
}
