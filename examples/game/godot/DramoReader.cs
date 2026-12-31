using Godot;
using Ink.Runtime;

public partial class DramoReader : Node
{
    [Export(PropertyHint.File, "*.json")]
    public string StoryPath { get; set; } = "res://story.json";
    public Story Story { get; private set; }
    public string Passage { get; private set; }

    public override void _Ready()
    {
        Story = new Story(FileAccess.GetFileAsString(StoryPath));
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
        GD.Print(Passage);
        foreach (var choice in Story.currentChoices)
            GD.Print($"{choice.index}. {choice.text}");
    }
}
