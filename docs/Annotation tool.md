# Annotation tool

Right-click a supported local image and choose **Annotate image**. Use the brush, arrow and text tools to mark up a screenshot or photo. Saving flattens the marks into pixels. Keep a copy if you may need the unmarked original.

## Save an edit

- **Save** or `Ctrl/Cmd+S` updates the original when the clicked link is its only verified reference.
- If there are other references or the reference index is incomplete, **Only here** creates a copy for the selected link. **Overwrite original** changes the image for every note and Canvas that uses it. Cancel to continue editing.
- **Save as copy** always requests a separate file. For example, `scope.png` becomes `scope-edit.png` alongside the original. Name conflicts add a number. Copy actions require an identified link.
- If the note or image changed during editing, reopen the editor before trying again. If a new file was created but the link could not be saved, check the path in the notice. The plugin keeps the copy.

Crop and perspective use the [same save rules](../README.md#crop-and-annotation). Transparent pixels require an output format that supports an alpha channel.

[Watch the annotation walkthrough](https://github.com/user-attachments/assets/19660874-7a92-4784-b3d1-d38135422b8b)

![image](https://github.com/user-attachments/assets/ce214b00-587f-4135-8505-fac89e265dfd)

## Add annotations

Press `B` for Brush, `A` for Arrow or `T` for Text. Use `Ctrl/Cmd+Z` to undo and `Ctrl/Cmd+Shift+Z` to redo.

![image](https://github.com/user-attachments/assets/2ec87dfc-7a57-416b-8a7f-d87d14cad726)

## Edit marks

- Press the active tool's shortcut again to return to selection mode. Select an object to move or resize it.
- Double-click the canvas to add text. Double-click existing text to edit it.
- Choose a swatch or use the color picker. The palette includes dominant colors sampled from the image and their complements.

![image](https://github.com/user-attachments/assets/9430725a-aa8d-4272-8195-d21c9a8deed5)
![image](https://github.com/user-attachments/assets/2fd43b98-a489-4d23-b91e-0ae695e632fa)

## Delete marks

Press Backspace or Delete to remove the selection. Use `Ctrl/Cmd+A` to select all marks when the text editor is closed.

## Navigate

Scroll to zoom. Hold Space and drag to pan.

## Blending modes

Choose Multiply, Screen, Overlay, Darken, Lighten, Color Dodge, Color Burn, Hard Light, Soft Light, Difference or Exclusion. The example compares Normal and Multiply.

![Obsidian_KhwgtX04aK](https://github.com/user-attachments/assets/7b1500a9-297b-4320-ba5a-9f446c6b3a4c)

## Tool presets

Each tool has three slots. Choose a brush, arrow or text tool, set its size, opacity and blend mode, then hold Shift and click a numbered slot to save it. Click the slot to recall it.

![image](https://github.com/user-attachments/assets/1dc2bcdc-da4a-41d5-af19-118a8978e543)

## Backgrounds

Choose transparent, white, black, grid or dots before saving. For example, a white background keeps dark marks visible when you open the finished image in dark mode.

![Obsidian_MiD9hDcxjo](https://github.com/user-attachments/assets/24ab0e1a-0095-4936-84f5-61eaabd391f8)

![image](https://github.com/user-attachments/assets/9a8a1490-872e-45b5-9e2a-7ed2616e5829)

## Layer order

Select a mark and bring it forward or send it back to change which objects overlap.

![Obsidian_z8gDgYHWU5](https://github.com/user-attachments/assets/ea312b9d-dbcf-4963-85ba-c9824c9a2153)

## Text backgrounds

[Watch the text background example](https://github.com/user-attachments/assets/38ef5d1f-4cbd-4ce5-9b52-4c830694a0e9)

![image](https://github.com/user-attachments/assets/71b8d71d-2608-441a-91cd-b7003b84d23a)

![image](https://github.com/user-attachments/assets/828c1128-719a-45ef-a5fd-cad2c7222e71)

## Limits

Saved marks cannot be edited as separate objects. If you need editable shapes and layers, use the [drawing engines](../README.md#drawing-engines). Dragging extra images into the annotation editor is unsupported.
