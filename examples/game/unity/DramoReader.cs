using Ink.Runtime;
using UnityEngine;

// Assign the exported .json in the Inspector. Bind UI buttons to Choose(index).
public sealed class DramoReader : MonoBehaviour
{
    [SerializeField] private TextAsset storyJson;
    public Story Story { get; private set; }
    public string Passage { get; private set; }

    private void Awake()
    {
        Story = new Story(storyJson.text);
        Read();
    }

    public void Choose(int index)
    {
        Story.ChooseChoiceIndex(index);
        Read();
    }

    private void Read()
    {
        Passage = Story.ContinueMaximally();
        Debug.Log(Passage);
        foreach (var choice in Story.currentChoices)
            Debug.Log($"{choice.index}. {choice.text}");
    }
}
