b $4000 ULA bitmap in the supplied title snapshot
b $5800 ULA attributes
b $5B00 Two Horace poses on the thread
b $5B40 Cliff edge, crescent, pixel masks, slope
w $5B70 Four starting ledges
b $5B78 63 two-bit samples; index 63 reads $5BB7
b $5BB7 Three ROM beeper events
b $5BC0 Lair strip attributes, then nine initial player bytes at $5BC4
b $5BCD Mutable four-cell web strip
w $5BED Ten spider spawn addresses
b $5C01 Spectrum system variables and BASIC workspace
b $5CD0 Hill scene defaults
b $5CDD Three jump tones
b $5CE6 Bottom strip, then six-tile ladder at $5D06
w $5D36 Directional pose table A
b $5D3E Horace poses A
w $5DBE Directional pose table B
b $5DC6 Horace poses B, airborne and death poses
b $5EC6 Data boundary
b $5EC7 Workspace, sprite blitter, pacing, PRNG, underlays, scene state
c $6000 Loader stub
c $6003 Clear workspace and set up stack
c $601D Title, new game and three-scene dispatcher
c $604F Hills loop
c $6091 Hills defaults
c $60B7 Build initial hill and skyline
c $6113 Clear rightmost skyline column
c $6129 Draw random connected skyline segments
c $6161 Advance hill and schedule a ledge
c $61F3 Shift active cliff edges
c $6268 Scroll one eight-pixel-high terrain strip
c $627F Scroll skyline by one pixel
c $62CA Rasterise line with an error accumulator
c $632A Generate eight terrain pixels
c $6365 Write the prepared tile
c $6375 Chasm loop
c $63B4 Chasm defaults
c $6402 Draw ceiling, ledges and cliff
c $64A2 Lair loop and wave completion
c $6514 Lair defaults
w $654C Five web patterns in order of damage
b $6556 Web and hole patterns
b $65A6 Spider, two walking frames, trapped and climbing
w $6626 Falling spider effect frame pointers
b $662E Four 32-byte effect frames (last continues into zero tile)
b $669E Blank tiles
b $66BE Title band one
b $670E Title band two
b $675E Title band three
b $67AE HUD and ROM print control sequences
b $67E5 Rotating credits
b $6829 Serum messages and blank strip
b $68BA Decimal score, high score, spider template, ledges and state
b $690F Eight actor records, twelve bytes each
b $696F Effect countdown and position
b $6972 Horace underlay and spare workspace
c $69A8 Reset scene state, clear screen and draw HUD
c $69DB Initialise new game
c $6A07 Print HUD and record
c $6A25 Compare five decimal digits and update high score
c $6A4A Add pending hundreds and print score
c $6A8A Normalise ASCII decimal digits
c $6AA8 Print serum count
c $6AD6 Suppress leading zeroes
c $6AEE Clear ULA bitmap and attributes
c $6B1C Tile blitter, bottom cell row first, then attributes
c $6B6E Scan keyboard rows
c $6C0E Death, serum and final pose
c $6C66 Select death note
c $6C82 Busy wait
c $6C8C Restore background pixels and attributes
c $6CE3 Save background pixels and attributes
c $6D3A Next two-bit PRNG sample
c $6D56 Compose four bits
c $6D67 Compose six bits
c $6D78 Find trapped spider under Horace
c $6DBC Attribute contact test
c $6DF1 Output beeper pulses on port FE
c $6E1F Choose a lair spawn address
c $6E36 Display and clear serum message
c $6E92 Clear red from the player underlay
c $6EA5 Generate five web levels and base
c $6F23 Draw four consecutive tiles
c $6F37 Draw climbable web ladders
c $6F7E Title, credits, sound and start key
c $6FDF Expand a packed title band
c $701C Hills spider controller
c $7039 Hills spawn scheduler
c $70B3 Compute spider patrol limits from ledges
c $710D Move and draw hills spiders
c $71AA One hills spider substep
c $71FE Chasm spider controller
c $7218 Update threads
c $7238 Spawn ceiling spider
c $72AA Patrol between two columns
c $7332 Erase threads
c $7342 Draw vertical lengths
c $738C Vary the two pixels across the thread
c $73A6 Follow ceiling spiders, adjust attached length
c $7402 Adjust thread during attachment
c $741C Lair spider controller
c $7431 Advance falling-spider graphic
c $7462 Count and spawn up to eight spiders
c $7492 Initialise one actor
c $74B5 Lair AI, traps, movement and animation
c $762A Trapped spider recovery
c $768B Enter trap or repair web
c $76B9 Redraw a two-cell web pattern
c $76E1 Spider step with screen and attribute tests
c $7789 Sample two by two attributes above and below
c $77B5 Choose change of direction at a ladder
c $77DF Horace in the first two scenes
c $7851 Hills hazard contact
c $7886 Walk, jump and draw
c $7974 Release over the far bank
c $7989 Start jump or attempt a thread transfer
c $79B7 Check thread reach, direction and timing
c $7A38 Swept beeper effect
c $7A41 Jump trajectory and landing
c $7B14 Play next jump tone
c $7B2C Descend to exit or ride a thread
c $7C15 Horace in the lair
c $7C37 Initialise player and underlay
c $7C6D Lair movement, gravity, contact, draw
c $7DB2 Complete stamp and damage web or dislodge spider
c $7E17 Interpret directions and test ladder
c $7E6C Start stamp
c $7EA7 Stamping poses and vertical displacement
c $7ECE Alternate directional poses
c $7F07 Restore lair after death
c $7F8B Restore each active spider background
b $7FC1 Unreached fragment
c $7FE0 Loader stub reached from $6000
b $7FED Stack and remnants
s $8000 Empty RAM
b $FF00 Upper RAM including character-like data
